import * as THREE from 'three';
import { Arm, HAND_POSES, HAND_DETAIL } from './hands.js';
import { buildClips, makeSampleResult, BOLT_LIFT, BOLT_DRAW, PUMP_TRAVEL } from './clips.js';
import { triCount, mergeAll } from './geometry.js';
import { bowPose, newBowPose, placeSegment, LIMB_ROOT } from './bow.js';
import {
  Spring,
  Spring3,
  Noise1,
  clamp,
  clamp01,
  lerp,
  damp,
  smootherstep,
  wrapPi,
  TAU,
} from './mathx.js';

/**
 * THE VIEWMODEL RIG.
 *
 * Everything the player looks at for the whole game happens in this file. It is
 * a stack of *additive procedural layers* over one base pose — no baked clips
 * for anything continuous:
 *
 *   base      hip / ADS / sprint / low-ready pose blend
 *   sway      layered incommensurate noise, so idle never visibly loops
 *   bob       stride-driven figure-eight, scaled by speed and stance
 *   lag       the gun TRAILS camera rotation on a spring, overshoots, settles.
 *             This is the single detail that makes a viewmodel feel real.
 *   recoil    per-shot rotational + positional impulse, spring-damper return
 *   clip      keyframed reload / inspect / draw additive offset
 *
 * ADS alignment is computed, not authored: the rig solves for the translation
 * that puts the weapon's sight node exactly on the camera axis at the right eye
 * relief, so the optic is pixel-centred at full ADS whatever the weapon.
 *
 * The scene graph:
 *   viewScene
 *     anchor          <- copies the world camera transform every frame, so the
 *                        gun is lit and shadowed as if it were in the world
 *       rig           <- the animation stack writes here
 *         weapon      <- body meshes + moving-part groups
 *         armL/armR   <- two-bone IK, hands welded to the weapon's grips
 *       reticle       <- collimated dot, placed on the optical axis in camera
 *                        space so it behaves like real glass
 */

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
/** Guns held one-handed: the support hand only shows while a clip uses it. */
const ONE_HAND = new Set(['pistol', 'hook', 'star', 'fist']);
/** The shooting hand's pose when it is not on a grip: thrown stars are pinched between the fingers. */
const REST_POSE = { star: 'pinch' };
/** Break-top revolver: how far the barrel tips open (rad), and how far the hammer falls on a shot. */
const BREAK_OPEN = 1.05;
const HAMMER_FALL = 0.62;
/** Where a twirling gun turns: the trigger guard, where the index finger hooks it (weapon space). */
const SPIN_PIVOT = new THREE.Vector3(0, -0.012, -0.016);
const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _m = new THREE.Matrix4();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _m2 = new THREE.Matrix4();
const _m3 = new THREE.Matrix4();
const _qk = new THREE.Quaternion();
const _pk = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
/** Camera-space mirror (x -> -x): the left gun of a pair is the right one reflected. */
const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);
/** Per-gun kick of a dual pair: how far back (m) and up (rad) a shot throws that gun. */
const TWIN_KICK = { back: 0.034, pitch: 0.2, roll: 0.06, time: 0.11 };

/**
 * Re-shape the curvature vertex masks baked by `materials.bakeMasks`.
 *
 * bakeMasks writes a LINEAR convexity ramp into vColor.rgb (wear / grime / AO).
 * On architecture that is right — a wall has interior vertices for the ramp to
 * fall off against. On chamfered hard-surface geometry there are none, so the
 * ramp runs from the chamfer to the middle of the panel and the whole face
 * reads as worn metal. Raising the exponent collapses that ramp back onto the
 * chamfer's own vertices, which is the outer 1-2 mm of the edge — the only place
 * a rifle actually polishes through.
 *
 * @param {THREE.BufferGeometry} geo   must already carry a `color` attribute
 */
function shapeMasks(geo, o) {
  const col = geo.getAttribute('color');
  if (!col) return geo;
  const a = col.array;
  const amp = [o.wearAmp ?? 1, o.grimeAmp ?? 1, o.aoAmp ?? 1];
  const exp = [o.wearExp ?? 1, o.grimeExp ?? 1, o.aoExp ?? 1];
  for (let i = 0; i < a.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = a[i + k];
      a[i + k] = v <= 0 ? 0 : amp[k] * Math.pow(v > 1 ? 1 : v, exp[k]);
    }
  }
  col.needsUpdate = true;
  return geo;
}

/** Right-handed hand basis from a finger direction and a back-of-hand direction. */
function handBasis(out, finger, back) {
  _v.set(-finger[0], -finger[1], -finger[2]).normalize(); // hand +Z
  _v2.set(back[0], back[1], back[2]);
  _v2.addScaledVector(_v, -_v2.dot(_v));
  if (_v2.lengthSq() < 1e-8) _v2.set(0, 1, 0).addScaledVector(_v, -_v.y);
  _v2.normalize(); // hand +Y
  _v3.crossVectors(_v2, _v).normalize(); // hand +X
  _m.makeBasis(_v3, _v2, _v);
  return out.setFromRotationMatrix(_m);
}

export class Viewmodel {
  constructor(ctx, mats) {
    this.ctx = ctx;
    this.mats = mats;
    this.rng = ctx.rng.fork();

    this.anchor = new THREE.Object3D();
    this.anchor.name = 'ow-viewmodel-anchor';
    this.rig = new THREE.Object3D();
    this.rig.name = 'ow-viewmodel-rig';
    this.anchor.add(this.rig);
    ctx.viewScene.add(this.anchor);

    // ---- arms -------------------------------------------------------------
    // Tablet build: flat palette gloves/sleeves to match the low-poly guns.
    const lite = !!ctx.config.q?.lite;
    const handMats = lite
      ? { glove: mats.get('lp_glove'), pad: mats.get('lp_grip'), seam: mats.get('lp_grip'), sleeve: mats.get('lp_sleeve') }
      : {
          glove: mats.get('glove'),
          pad: mats.get('glove_pad'),
          seam: mats.get('glove_seam'),
          sleeve: mats.get('sleeve'),
        };
    // Shoulder joints in CAMERA space: ~200 mm lateral, ~210 mm below the eye
    // and only just behind it.
    //
    // Two constraints fight here. Too far BACK and a 570 mm arm cannot reach the
    // handguard, so the two-bone solve clamps and the elbow locks dead straight
    // — the "broomstick arm". Too far FORWARD (a properly bladed stance) and the
    // upper arm itself lands inside the near frustum, so a 100 mm-wide sleeve
    // fills half the screen. The support hand is therefore placed on the REAR of
    // the handguard instead, which buys the reach without moving the joint into
    // shot.
    this.armR = new Arm(1, handMats, {
      scale: 1,
      shoulderX: 0.205,
      shoulderY: -0.2,
      shoulderZ: 0.06,
      pose: 'grip',
    });
    // The shoulders stay BEHIND the eye. Blading the support shoulder forward to
    // reach the handguard was tried and measured: at z=-0.075 the 89 mm forearm
    // sleeve crosses the frame diagonally and hides the barrel and the muzzle,
    // which is precisely the failure the note above warns about. The reach is
    // bought by cheating the bones 10% long instead — see hands.js L_UPPER.
    this.armL = new Arm(-1, handMats, {
      scale: 0.97,
      shoulderX: 0.2,
      shoulderY: -0.22,
      shoulderZ: 0.02,
      pose: 'clamp',
    });
    this.rig.add(this.armR.root);
    this.rig.add(this.armL.root);
    // The thumb-side support hand (weapons whose def.support.style says so).
    // setActive swaps it in as this.armL; only one left arm is ever visible.
    this.armLStd = this.armL;
    this.armLThumb = this._makeThumbSideArm(handMats);
    this.armLThumb.root.visible = false;
    this.rig.add(this.armLThumb.root);
    /**
     * The arms get the SAME curvature-mask treatment the weapon does. Without
     * this every wear/grime/AO number in `sleeve`, `glove`, `glove_pad` and
     * `glove_seam` is dead code — see Arm.bakeSurfaceMasks. It has to happen
     * before `_fitSupportHand` runs, because that adds contact AO into the same
     * attribute with Math.max and would otherwise be overwritten.
     */
    const bakeArms = this.mats.lib?.bakeMasks?.bind(this.mats.lib) ?? null;
    if (bakeArms) {
      this.armR.bakeSurfaceMasks(bakeArms, shapeMasks, this.rng);
      this.armL.bakeSurfaceMasks(bakeArms, shapeMasks, this.rng);
    }
    // Body-fixed shoulders, expressed in camera space and re-based into rig
    // space every frame so the elbows do not swing when the gun moves.
    this.shoulderR = new THREE.Vector3(0.205, -0.2, 0.06);
    this.shoulderL = new THREE.Vector3(-0.2, -0.22, 0.02);

    // ---- reticle ----------------------------------------------------------
    this.reticle = new THREE.Object3D();
    this.reticle.name = 'ow-reticle';
    this.anchor.add(this.reticle);
    /**
     * A 2 MOA dot with a soft halo, a dark keyline and a 12-segment outer ring.
     *
     * All four are authored at UNIT radius and scaled together by the dot's
     * angular size in `_updateReticle`, so the whole reticle is one shape that
     * grows and shrinks as a unit — proportions can never drift.
     *
     *   core     the emitter. 0xff1a08 at intensity 1.35, and the intensity is
     *            measured — twice, because the first analysis was wrong.
     *
     *            The old note here reasoned about how much GREEN the emitter adds
     *            and concluded 3.2 was safe. It is not, and the reason is the tone
     *            curve, not the additive maths: the frame is graded with AgX (see
     *            render/composite.js), and AgX's whole signature is that it
     *            DESATURATES as it approaches display white. A pixel whose red
     *            channel is 3.2 over a mid-grey background comes out of the curve
     *            at rgb(255,248,239) whatever its green and blue were — measured on
     *            ads.png, a white dot, exactly what the previous note said it had
     *            fixed. There is no colour available up there.
     *            0.95 keeps the core on the near-linear part of the curve, where a
     *            saturated red stays a saturated red, and the halo + ring below are
     *            what carry the "it is an emitter" read instead of raw radiance.
     *   halo     1.6x the core radius, ~6% alpha. This is the bloom seed and the
     *            reason the dot looks like it is BEHIND glass. It has to stay
     *            tight; the old 0.0095 rad / 0.34 alpha halo was 23 px across and
     *            was what actually read on screen — a soft salmon blob.
     *   rim      a NORMALLY blended dark keyline. Additive blending cannot draw
     *            anything darker than what is behind it, so without a separate
     *            ring the dot dissolves the moment it crosses a blown-out sky.
     *   ring     12 arc segments at 3.2x the dot radius, 35% of its radiance.
     *            A bare dot at 8 px is indistinguishable from a dead subpixel;
     *            the segmented ring is what makes it read as an EMITTER, and it
     *            is the standard 65 MOA circle-dot every modern sight ships.
     */
    const core = new THREE.CircleGeometry(1, 32);
    const halo = new THREE.CircleGeometry(1.6, 32);
    const rim = new THREE.RingGeometry(1, 1.42, 32, 1);
    const RING_SEGS = 12;
    const ringArcs = [];
    for (let i = 0; i < RING_SEGS; i++) {
      const a0 = (i / RING_SEGS) * TAU;
      ringArcs.push(new THREE.RingGeometry(2.98, 3.42, 4, 1, a0, (TAU / RING_SEGS) * 0.56));
    }
    const ring = mergeAll(ringArcs);
    this._reticleGeo = [core, halo, rim, ring];
    this.dotCore = new THREE.Mesh(core, mats.reticle(0xff1206, 0.95));
    this.dotHalo = new THREE.Mesh(halo, mats.reticle(0xff2a0c, 0.34));
    this.dotRim = new THREE.Mesh(rim, mats.reticleOutline(0.85));
    this.dotRing = new THREE.Mesh(ring, mats.reticle(0xff1206, 0.95 * 0.5));
    // Skin reticles (skins.js `reticle`): a chevron whose tip is the aim point, in the
    // skin's colour; the standard red circle-dot otherwise. Swapped in _reticleStyle.
    const chev = (pts) => {
      const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      return new THREE.ShapeGeometry(sh);
    };
    this._styles = {
      dot: { core, rim, color: 0xff1206, halo: 0xff2a0c },
      chevron: {
        core: chev([[0, 0.5], [1.95, -1.4], [1.5, -1.85], [0, -0.38], [-1.5, -1.85], [-1.95, -1.4]]),
        rim: chev([[0, 0.95], [2.4, -1.45], [1.5, -2.35], [0, -0.85], [-1.5, -2.35], [-2.4, -1.45]]),
      },
    };
    this._reticleGeo.push(this._styles.chevron.core, this._styles.chevron.rim);
    this._mats = mats;
    this._styleKey = 'dot:16716294';
    this.dotHalo.renderOrder = 19;
    this.dotRim.renderOrder = 20;
    this.dotRing.renderOrder = 20;
    this.dotCore.renderOrder = 21;
    this.reticle.add(this.dotHalo);
    this.reticle.add(this.dotRim);
    this.reticle.add(this.dotRing);
    this.reticle.add(this.dotCore);
    for (const m of [this.dotCore, this.dotHalo, this.dotRim, this.dotRing]) {
      m.frustumCulled = false;
      m.userData.owNoPrepass = true;
      m.userData.owNoShadow = true;
    }

    // ---- animation state --------------------------------------------------
    this.weapons = new Map();
    this.active = null;

    this.adsT = 0;
    this.adsTarget = 0;
    this.sprintT = 0;
    this.lowReadyT = 0;
    this.bobPhase = 0;
    this.stepT = 0;
    this.noiseT = 0;
    this.triggerT = 0;
    this.triggerTarget = 0;

    this.lag = new Spring3(5.4, 0.46);
    this.lagRot = new Spring3(6.2, 0.42);
    this.recPos = new Spring3(9, 0.42);
    this.recRot = new Spring3(9, 0.42);
    this.jumpSpring = new Spring(5.5, 0.5);
    this.landSpring = new Spring(7.5, 0.55);
    this.settle = new Spring3(2.2, 0.7);

    this.noise = [];
    for (let i = 0; i < 6; i++) this.noise.push(new Noise1(this.rng, 512));
    this.noiseRates = [0.13, 0.19, 0.271, 0.083, 0.117, 0.163];

    this._angVel = { yaw: 0, pitch: 0 };
    this._prevYaw = 0;
    this._prevPitch = 0;
    this._hasPrev = false;

    // clip playback
    this.clip = null;
    this.clipT = 0;
    this.clipPrevT = 0;
    this.clipResult = makeSampleResult();
    this.onClipEvent = null;

    // moving-part drive
    this.boltCycle = 0; // 0..1, driven by firing
    this.boltHold = 0; // 1 = locked back (empty)
    this.magInHand = 0;
    this.magVisible = true;

    // preallocated working state
    this._basePos = new THREE.Vector3();
    this._baseQuat = new THREE.Quaternion();
    this._adsPos = new THREE.Vector3();
    this._adsQuat = new THREE.Quaternion();
    this._tmpPos = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._handPos = new THREE.Vector3();
    this._handQuat = new THREE.Quaternion();
    this._handPosL = new THREE.Vector3();
    this._handQuatL = new THREE.Quaternion();
    this._sightLocal = new THREE.Vector3();
    this._lhandTarget = new THREE.Vector3();
    this._lhandFinger = [0, 0, 0];
    this._lhandBack = [0, 0, 0];
    this._muzzleWorld = new THREE.Vector3();
    this._muzzleDir = new THREE.Vector3();
    this._ejectWorld = new THREE.Vector3();
    this._ejectVel = new THREE.Vector3();

    this.debugFrozen = false;
    /** Set false by the preview harness to leave the cameras alone. */
    this.trackCamera = true;
    this.rigOverride = null;
    this._scriptedFire = -1;
    this._scriptShots = 0;
    /** Dual pistols: which gun fired last (1 right, 0 left) and each gun's kick (0..1). */
    this.twinSide = 1;
    this._twinKick = [0, 0];
  }

  /* ====================================================================== */
  /*  construction                                                          */
  /* ====================================================================== */

  /**
   * Turn a model description (body + moving assemblies + nodes) into meshes.
   * One mesh per material per assembly: a whole rifle lands in 7-9 draw calls.
   */
  addWeapon(model, def) {
    const group = new THREE.Object3D();
    group.name = `weapon-${model.id}`;
    group.visible = false;
    this.rig.add(group);

    let tris = 0;
    const meshes = [];
    // Low-poly guns use a flat palette: no curvature/grime masks to bake.
    const bake = model.accent !== undefined ? null : (this.mats.lib?.bakeMasks?.bind(this.mats.lib) ?? null);

    const build = (asm, parent, wearScale = 1) => {
      const map = asm.build();
      for (const [matKey, geo] of map) {
        // Curvature masks: convex chamfers wear to bright metal, creases fill
        // with grime. This is what stops the gun reading as clean plastic.
        if (bake) {
          /**
           * Chamfered hard-surface geometry has no interior vertices on a face,
           * so a per-vertex edge mask interpolates linearly from the chamfer all
           * the way to the far side of the panel: a rail tooth, a mount top face
           * or a handguard slat comes out uniformly worn, which is what turned
           * the rail teeth into flat near-white bars and the mount into beige MDF.
           *
           * Bake the mask at full amplitude and then SHAPE it (below): raising the
           * exponent is the only knob that pulls a vertex-interpolated ramp back
           * onto the outer millimetre or two of the edge, because it pushes
           * everything below the chamfer's own vertices toward zero.
           */
          const soft = matKey === 'polymer' || matKey === 'rubber' || matKey === 'polymer_tan';
          bake(geo, { wear: 1, grime: 1, ao: 1, edgeThreshold: 0.16, rng: this.rng });
          shapeMasks(geo, {
            /**
             * wearAmp comes DOWN and grimeAmp goes UP.
             *
             * With the viewmodel recalibrated to be diffuse-dominant (see
             * materials.js `alu`), the wear layer's contrast against the base
             * albedo is what decides whether a chamfer reads as polished alloy or
             * as a white pencil line, and on small parts — where every vertex is
             * convex — it decides whether a takedown pin reads as steel or as a
             * cream plastic cube. 0.9 -> 0.62 on hard surfaces.
             *
             * Grime is the opposite: it is the only mask that paints the CONCAVE
             * side of the geometry, so it is what puts dirt in the magwell corners,
             * the trigger-guard fillet, the rail slots and the seam between the
             * handguard panels. Those creases were reading perfectly clean, which
             * is a large part of "props read as pasted-on decals" applied to a gun.
             */
            wearAmp: (soft ? 0.42 : 0.62) * wearScale,
            wearExp: soft ? 3.4 : 2.8,
            grimeAmp: 1.15,
            grimeExp: 1.25,
            aoAmp: 1.0,
            aoExp: 1.15,
          });
        }
        // low-poly guns: each gun has its own slot materials, so a skin recolours that gun only
        const mat = model.accent !== undefined && this.mats.forGun ? this.mats.forGun(matKey, model.id) : this.mats.get(matKey);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `${asm.name}-${matKey}`;
        // The viewmodel does not cast into the cascades (it is not in the world
        // scene), but it absolutely must RECEIVE the sun shadow: without this the
        // gun is lit at full sun while the street around it is in shade, which is
        // the single most obvious "pasted-on sticker" tell.
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        parent.add(mesh);
        meshes.push(mesh);
        tris += triCount(geo);
      }
    };

    build(model.body, group);

    const parts = {};
    for (const [name, asm] of Object.entries(model.moving)) {
      const sub = new THREE.Object3D();
      sub.name = `${model.id}-${name}`;
      group.add(sub);
      build(asm, sub, name === 'magazine' ? 0.8 : 1);
      parts[name] = sub;
    }

    // Seat the moving parts at their rest transforms.
    const n = model.nodes;
    if (parts.magazine && n.magSeat) applyNode(parts.magazine, n.magSeat);
    if (parts.charging && n.chargeRest) applyNode(parts.charging, n.chargeRest);
    if (parts.bolt && n.boltRest) applyNode(parts.bolt, n.boltRest);
    if (parts.slide && n.slideRest) applyNode(parts.slide, n.slideRest);
    if (parts.trigger && n.triggerPivot) applyNode(parts.trigger, n.triggerPivot);
    if (parts.selector && n.selectorPivot) applyNode(parts.selector, n.selectorPivot);
    if (parts.boltHandle && n.boltHandlePivot) applyNode(parts.boltHandle, n.boltHandlePivot);
    if (parts.pump && n.pumpRest) applyNode(parts.pump, n.pumpRest);
    if (parts.break && n.breakPivot) {
      // break-top: the barrel half tips on the hinge, and the hook rides in its launcher
      applyNode(parts.break, n.breakPivot);
      if (parts.hook) {
        parts.break.add(parts.hook);
        parts.hook.position.fromArray(n.breakPivot.pos).negate();
      }
    }

    const entry = {
      id: model.id,
      def,
      model,
      group,
      parts,
      meshes,
      tris,
      clips: buildClips(model.nodes, def),
      // the sight point and its axis, in weapon space
      sight: new THREE.Vector3().fromArray(model.nodes.sight),
      ironSight: new THREE.Vector3().fromArray(model.nodes.ironSight ?? model.nodes.sight),
      muzzle: new THREE.Vector3().fromArray(model.nodes.muzzle),
      eject: new THREE.Vector3().fromArray(model.nodes.eject),
      ejectDir: new THREE.Vector3().fromArray(model.nodes.ejectDir ?? [1, 0.4, 0.2]).normalize(),
      optic: model.nodes.opticGlass ?? null,
      magSeatPos: new THREE.Vector3().fromArray(model.nodes.magSeat.pos),
      magSeatQuat: new THREE.Quaternion().setFromEuler(
        new THREE.Euler().fromArray(model.nodes.magSeat.rot)
      ),
      gripR: model.nodes.gripR,
      gripL: model.nodes.gripL,
      chargePull: new THREE.Vector3().fromArray(model.nodes.chargePull ?? [0, 0, 0]),
      boltTravel: new THREE.Vector3().fromArray(model.nodes.boltTravel ?? [0, 0, 0]),
      slideTravel: new THREE.Vector3().fromArray(model.nodes.slideTravel ?? [0, 0, 0]),
      triggerPull: model.nodes.triggerPull ?? -0.3,
      magLen: model.magSize?.len ?? 0.2,
      shell: model.shell,
      lhandPose: ONE_HAND.has(model.id) ? 'cup' : 'clamp',
      oneHand: ONE_HAND.has(model.id),
      rpose: REST_POSE[model.id] ?? null,
      // break-top revolver: hinge, the cylinder's live rear face, the hammer that falls and re-cocks
      breakPivot: n.breakPivot ? new THREE.Vector3().fromArray(n.breakPivot.pos) : null,
      seatLive: new THREE.Vector3(),
      seatQLive: new THREE.Quaternion(),
      hammer: !!n.hammer,
    };
    this._fitSupportHand(entry);
    if (def?.dual) this._makeTwin(entry);
    this.weapons.set(model.id, entry);
    return entry;
  }

  /**
   * DUAL PISTOLS. The left gun is a clone of the right one (shared geometry and
   * materials) parented to the anchor and placed every frame at the right gun's
   * camera-space transform reflected in x. A negative-determinant matrix makes
   * the renderer flip the winding itself, so the mirrored gun is lit correctly.
   * The clone's objects are paired with the originals so moving parts (slide,
   * trigger, cell) follow.
   */
  _makeTwin(w) {
    const twin = w.group.clone(true);
    twin.name = `${w.group.name}-left`;
    twin.matrixAutoUpdate = false;
    twin.visible = false;
    this.anchor.add(twin);
    const src = [];
    const dst = [];
    w.group.traverse((o) => src.push(o));
    twin.traverse((o) => dst.push(o));
    w.twin = twin;
    w.twinPairs = src.map((o, i) => [o, dst[i]]).slice(1);
    w.twinMuzzle = new THREE.Vector3();
    w.dual = true;
    w.oneHand = false;
  }

  /** The kick of one gun of a pair, as a local transform (pos/quat) about the grip. */
  _twinKickLocal(side, pos, quat) {
    const k = this._twinKick[side];
    // out fast, back with a small overshoot
    const a = k > 0.7 ? (1 - k) / 0.3 : k / 0.7;
    pos.set(0, a * 0.006, a * TWIN_KICK.back);
    _e.set(a * TWIN_KICK.pitch, 0, a * TWIN_KICK.roll, 'XYZ');
    quat.setFromEuler(_e);
  }

  /**
   * GROUND THE SUPPORT HAND ON THE HANDGUARD — once, at build time.
   *
   * Two halves, and both are needed: geometry alone still reads as two floating
   * objects, and AO alone cannot close a 10 mm gap.
   *
   *  1. `Arm.fitToCylinder` searches each distal joint for the rotation that puts
   *     that fingertip's contact patch on the handguard surface (<=1 mm off, up
   *     to 1.5 mm buried), measured through the real transform chain rather than
   *     derived analytically — see the note there for why the analytic version
   *     was 8-14 mm out in every frame despite the maths being right.
   *  2. The contact points that come back are then used to bake a contact-AO
   *     gradient into BOTH sides of the interface: the handguard here, the glove
   *     in `Arm.bakeContactAO`. 0.55 multiply at the contact, easing to 1.0 over
   *     12 mm.
   *
   * The AO mask lives in vColor.b, which the library's shader turns into
   * `orm.r *= 1 - vColor.b * wear[2]`; wear[2] is 0.5 on every weapon material,
   * so a mask of 0.9 is the 0.55 multiply asked for.
   */
  /**
   * The faceted left hand for the thumb-side hold. From the camera only the
   * wrist, the palm and the stub of the index finger show, standing up the near
   * flank of the handguard, so the thumb is hidden (it only ever crossed the
   * gun or speared the palm), the index keeps its first segment only, and the
   * whole arm wears one material so sleeve, cuff and glove read as one block.
   */
  _makeThumbSideArm(handMats) {
    const prev = HAND_DETAIL.faceted;
    HAND_DETAIL.faceted = true;
    const arm = new Arm(-1, handMats, { scale: 0.97, shoulderX: 0.2, shoulderY: -0.22, shoulderZ: 0.02, pose: 'clamp' });
    HAND_DETAIL.faceted = prev;
    arm.hand.scale.set(1.2, 1.6, 1.05);
    arm.thumb.root.visible = false;
    for (const c of arm.fingers[0].joints[1].children) c.visible = false;
    arm.root.traverse((o) => {
      if (o.material) o.material = handMats.glove;
    });
    return arm;
  }

  _fitSupportHand(w) {
    const hg0 = w.model.nodes.handguard;
    const sup = w.def?.support;
    if (sup?.style === 'thumbSide' && hg0) {
      w.gripL = { ...w.gripL, ...sup.gripL };
      w.shoulderL = new THREE.Vector3().fromArray(sup.shoulderL);
      w.armL = this.armLThumb;
      // The clips return the hand to gripL: rebuild them on the new grip.
      w.clips = buildClips({ ...w.model.nodes, gripL: w.gripL }, w.def);
    }
    const hg = sup?.handguardR && hg0 ? { ...hg0, r: sup.handguardR } : hg0;
    const gL = w.gripL;
    if (!hg || !gL || w.oneHand) return;
    const std = this.armL;
    if (w.armL) this.armL = w.armL;
    try {
      this._fitSupportHandOn(w, hg, gL);
    } finally {
      this.armL = std;
    }
  }

  _fitSupportHandOn(w, hg, gL) {
    this._handPosL.fromArray(gL.pos);
    handBasis(this._handQuatL, gL.finger ?? [0.82, 0.5, -0.28], gL.back ?? [-0.5, 0.32, -0.8]);
    const poseName = `clamp:${w.id}`;
    this.armL.setPose('clamp');
    const contacts = this.armL.fitToCylinder(
      this._handPosL,
      this._handQuatL,
      hg.axis,
      hg.dir,
      hg.r,
      { clearance: 0.001, poseName }
    );
    w.lhandPose = poseName;
    // Only keep contacts that actually landed on the handguard's own extent —
    // a fingertip that overshot past the end cap must not paint AO on the barrel.
    const z0 = Math.max(hg.z0, hg.z1);
    const z1 = Math.min(hg.z0, hg.z1);
    const kept = contacts.filter((p) => p.z <= z0 + 0.012 && p.z >= z1 - 0.012);
    this.armL.bakeContactAO(kept, 0.012, 0.7);
    this._bakeContactAOOnWeapon(w, kept, 0.012, 0.9);
    this.armL.setPose(poseName);
  }

  /**
   * The weapon side of the same contact gradient. The handguard geometry already
   * carries wear/grime/AO masks from `bakeMasks`, so this only ever RAISES the
   * AO channel — the edge-wear and grime layers are untouched.
   */
  _bakeContactAOOnWeapon(w, contacts, radius, peak) {
    if (!contacts.length) return;
    const r2 = radius * radius;
    for (const mesh of w.meshes) {
      const geo = mesh.geometry;
      const pos = geo.getAttribute('position');
      const col = geo.getAttribute('color');
      if (!pos || !col) continue;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i);
        let closest = Infinity;
        for (const c of contacts) {
          const d2 = _v.distanceToSquared(c);
          if (d2 < closest) closest = d2;
        }
        if (closest > r2) continue;
        const t = 1 - Math.sqrt(closest) / radius;
        const s = t * t * t * (t * (t * 6 - 15) + 10);
        const k = i * 3 + 2;
        col.array[k] = Math.max(col.array[k], peak * s);
      }
      col.needsUpdate = true;
    }
  }

  /**
   * Swap a gun's model for another (a skin on a PC, whose detailed models take no
   * skin: the skinned gun is the low-poly one). Keeps it in hand if it was.
   */
  replaceWeapon(model, def) {
    const old = this.weapons.get(model.id);
    const wasActive = old && old === this.active;
    if (old) {
      old.group.removeFromParent();
      for (const m of old.meshes) m.geometry.dispose();
      this.weapons.delete(model.id);
      if (wasActive) this.active = null;
    }
    const entry = this.addWeapon(model, def);
    if (wasActive) this.setActive(model.id);
    return entry;
  }

  setActive(id) {
    const w = this.weapons.get(id);
    if (!w || w === this.active) return this.active;
    if (this.active) {
      this.active.group.visible = false;
      if (this.active.twin) this.active.twin.visible = false;
    }
    this.active = w;
    w.group.visible = true;
    if (w.twin) w.twin.visible = true;
    this._twinKick[0] = this._twinKick[1] = 0;
    this.recPos.reset();
    this.recRot.reset();
    this.settle.reset();
    this.boltCycle = 0;
    this.boltHold = 0;
    this.magInHand = 0;
    this.magVisible = true;
    this.armR.setPose('grip');
    const armL = w.armL ?? this.armLStd;
    if (armL !== this.armL) {
      this.armL.root.visible = false;
      this.armL = armL;
      this.armL.root.visible = true;
    }
    // The FITTED clamp for this weapon, not the authored one — see _fitSupportHand.
    this.armL.setPose(w.lhandPose ?? (ONE_HAND.has(id) ? 'cup' : 'clamp'));
    return w;
  }

  /* ====================================================================== */
  /*  clip playback                                                         */
  /* ====================================================================== */

  /** STORMBOW: the arrow leaves, the string snaps forward and wobbles, a new arrow comes up. */
  bowLoose(k = 1) {
    this._bowGone = 0.32;
    this._bowTwangT = 0;
    this._bowTwangA = 0.012 + 0.03 * k;
  }

  /** The bow's pose this frame (draw smoothed, the loose's wobble). */
  _bowNow(dt) {
    const target = this.bowDraw ?? 0;
    const d = this._bowD ?? 0;
    // the draw follows the trigger closely; the loose is instant
    this._bowD = target < d - 0.2 ? target : d + (target - d) * Math.min(1, dt * 18);
    this._bowTwangT = (this._bowTwangT ?? 9) + dt;
    const tw = (this._bowTwangA ?? 0) * Math.sin(this._bowTwangT * 70) * Math.exp(-this._bowTwangT * 16);
    if (this._bowGone > 0) this._bowGone = Math.max(0, this._bowGone - dt);
    return bowPose(this._bowD, tw, (this._bowPose ??= newBowPose()));
  }

  play(name) {
    const w = this.active;
    if (!w) return 0;
    const clip = w.clips[name];
    if (!clip) return 0;
    this.clip = clip;
    this.clipT = 0;
    this.clipPrevT = -1;
    return clip.duration;
  }

  stopClip() {
    this.clip = null;
    this.clipResult.active = false;
    this.clipResult.lhand.weight = 0;
  }

  get clipPlaying() {
    return this.clip !== null;
  }

  get clipName() {
    return this.clip?.name ?? null;
  }

  /* ====================================================================== */
  /*  impulses                                                              */
  /* ====================================================================== */

  /**
   * Per-shot viewmodel kick. `pitch`/`yaw` are the aim-space recoil for this
   * shot (from the deterministic pattern) so the visual climb matches where the
   * bullets are actually going.
   */
  addRecoil(pitch, yaw, first = false) {
    const w = this.active;
    if (!w) return;
    const r = w.def.recoil;
    const ads = this.adsT;
    // Aiming braces the weapon: less travel, faster return.
    const scale = lerp(1, 0.54, ads) * (first ? 1.18 : 1);
    const jitter = 0.86 + this.rng.float() * 0.3;
    this.recPos.f = r.freq;
    this.recPos.z = r.damping;
    this.recRot.f = r.freq * 0.92;
    this.recRot.z = r.damping;
    // A velocity impulse of v0 on a spring of angular frequency w peaks at
    // roughly v0/w, so the kick amplitudes below are in real metres/radians.
    const wp = TAU * this.recPos.f;
    const wr = TAU * this.recRot.f;
    this.recPos.kick(
      this.rng.signed() * r.kickBack * 0.2 * scale * wp,
      r.kickUp * scale * jitter * wp,
      r.kickBack * scale * jitter * wp
    );
    this.recRot.kick(
      (pitch * 5.5 + r.pitch * 1.4 + (r.flip ?? 0)) * scale * jitter * wr,
      (-yaw * 4.5 - this.rng.signed() * r.yaw * 0.8) * scale * wr,
      (this.rng.signed() * 0.4 + 0.6) * r.roll * scale * wr
    );
    // Slow settling drift after a burst — the muzzle keeps wandering a little.
    const ws = TAU * this.settle.f;
    this.settle.kick(
      this.rng.signed() * 0.0012 * scale * ws,
      0.0018 * scale * ws,
      this.rng.signed() * 0.003 * scale * ws
    );
    this.boltCycle = 1;
    if (w.dual) this._twinKick[this.twinSide ? 1 : 0] = 1;
  }

  jump() {
    this.jumpSpring.kick(-1.2);
  }

  land(speed = 3) {
    this.landSpring.kick(clamp(speed * 0.45, 0.4, 3.4));
  }

  /* ====================================================================== */
  /*  frame update                                                          */
  /* ====================================================================== */

  /**
   * @param {number} dt
   * @param {object} s  { ads, sprint, lowReady, speed, crouch, airborne,
   *                      trigger, empty, cycleTime }
   */
  update(dt, s) {
    this._dtLast = dt;
    const w = this.active;
    if (!w) return;
    const def = w.def;
    // Defensive: a non-positive or absurd dt would integrate the whole
    // animation stack backwards (a negative step snaps ADS straight to 1).
    dt = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;

    /* -------- camera-relative anchor ---------------------------------- */
    const cam = this.ctx.camera;
    const vcam = this.ctx.viewCamera;
    if (this.trackCamera) {
      cam.updateMatrixWorld();
      this.anchor.position.setFromMatrixPosition(cam.matrixWorld);
      this.anchor.quaternion.setFromRotationMatrix(cam.matrixWorld);
      // Keep the viewmodel camera coincident with the world camera: the renderer
      // uses that to decide the gun can share the world's shadow cascades.
      vcam.position.copy(this.anchor.position);
      vcam.quaternion.copy(this.anchor.quaternion);
    }

    /* -------- angular velocity for the lag layer ---------------------- */
    _e.setFromQuaternion(this.anchor.quaternion, 'YXZ');
    const yaw = _e.y;
    const pitch = _e.x;
    if (this._hasPrev && dt > 1e-5) {
      const dy = wrapPi(yaw - this._prevYaw) / dt;
      const dp = wrapPi(pitch - this._prevPitch) / dt;
      // Low-pass, then clamp: a teleport must not throw the gun off screen.
      this._angVel.yaw = damp(this._angVel.yaw, clamp(dy, -9, 9), 18, dt);
      this._angVel.pitch = damp(this._angVel.pitch, clamp(dp, -9, 9), 18, dt);
    } else {
      this._angVel.yaw = 0;
      this._angVel.pitch = 0;
    }
    this._prevYaw = yaw;
    this._prevPitch = pitch;
    this._hasPrev = true;

    /* -------- blends --------------------------------------------------- */
    const adsRate = 1 / Math.max(0.05, def.adsTime);
    // (working the bolt keeps the scope up: the hand is behind the glass anyway)
    const wantAds = this.clip && this.clip.name !== 'draw' && this.clip.name !== 'cycle' ? 0 : s.ads ? 1 : 0;
    this.adsTarget = wantAds;
    // Linear rate with a smootherstep shaping: a spring here reads as mushy.
    this.adsT = clamp01(this.adsT + (wantAds ? adsRate : -adsRate * 1.25) * dt);
    const ads = smootherstep(0, 1, this.adsT);

    const sprintTarget = s.sprint && !this.clip ? 1 : 0;
    this.sprintT = damp(this.sprintT, sprintTarget, 9, dt);
    this.lowReadyT = damp(this.lowReadyT, s.lowReady ? 1 : 0, 8, dt);

    this.triggerTarget = s.trigger ? 1 : 0;
    this.triggerT = damp(this.triggerT, this.triggerTarget, 26, dt);

    /* -------- base pose ------------------------------------------------ */
    const hipP = def.hipPos;
    const hipR = def.hipRot;
    this._basePos.set(hipP[0], hipP[1], hipP[2]);
    _e.set(hipR[0], hipR[1], hipR[2], 'XYZ');
    this._baseQuat.setFromEuler(_e);

    // Sprint / low-ready poses replace the hip pose.
    if (this.sprintT > 1e-3) {
      const p = def.sprintPos;
      const r = def.sprintRot;
      this._tmpPos.set(p[0], p[1], p[2]);
      _e.set(r[0], r[1], r[2], 'XYZ');
      this._tmpQuat.setFromEuler(_e);
      this._basePos.lerp(this._tmpPos, this.sprintT);
      this._baseQuat.slerp(this._tmpQuat, this.sprintT);
    }
    if (this.lowReadyT > 1e-3) {
      const p = def.lowReadyPos;
      const r = def.lowReadyRot;
      this._tmpPos.set(p[0], p[1], p[2]);
      _e.set(r[0], r[1], r[2], 'XYZ');
      this._tmpQuat.setFromEuler(_e);
      this._basePos.lerp(this._tmpPos, this.lowReadyT);
      this._baseQuat.slerp(this._tmpQuat, this.lowReadyT);
    }

    /* -------- ADS pose: solved, not authored --------------------------- */
    if (ads > 1e-4) {
      const cant = def.adsCant;
      _e.set(cant[0], cant[1], cant[2], 'XYZ');
      this._adsQuat.setFromEuler(_e);
      // sight point in rig space, then the translation that lands it on axis
      this._sightLocal.copy(w.sight).applyQuaternion(this._adsQuat);
      this._adsPos.set(0, 0, -def.eyeRelief).sub(this._sightLocal);
      this._basePos.lerp(this._adsPos, ads);
      this._baseQuat.slerp(this._adsQuat, ads);
    }

    /* -------- additive layers ------------------------------------------ */
    const swayScale = def.swayScale * lerp(1, 0.22, ads) * lerp(1, 1.5, this.sprintT);
    this.noiseT += dt;
    const n = this.noise;
    const nr = this.noiseRates;
    const t = this.noiseT;
    // Layered, incommensurate rates: the pattern does not repeat in a session.
    const swayX = n[0].fbm(t * nr[0], 3) * 0.55 + n[3].fbm(t * nr[3] * 2.3, 2) * 0.45;
    const swayY = n[1].fbm(t * nr[1], 3) * 0.55 + n[4].fbm(t * nr[4] * 2.1, 2) * 0.45;
    const swayZ = n[2].fbm(t * nr[2], 2) * 0.6 + n[5].fbm(t * nr[5] * 1.7, 2) * 0.4;
    // Breathing: a slow 0.22 Hz cycle under the noise.
    const breath = Math.sin(t * 1.38) * 0.5 + Math.sin(t * 0.61 + 1.1) * 0.25;

    let px = swayX * 0.0075 * swayScale;
    let py = (swayY * 0.006 + breath * 0.0022) * swayScale;
    let pz = swayZ * 0.004 * swayScale;
    let rx = (swayY * 0.021 + breath * 0.006) * swayScale;
    let ry = swayX * 0.028 * swayScale;
    let rz = swayZ * 0.017 * swayScale;

    /* -------- movement bob --------------------------------------------- */
    const speed = s.speed ?? 0;
    const bobAmt =
      def.bobScale * clamp01(speed / 4.2) * lerp(1, 0.28, ads) * (s.airborne ? 0.25 : 1);
    if (speed > 0.05) {
      // Stride frequency scales with speed; sprint takes longer strides.
      this.bobPhase += dt * (3.1 + speed * 0.72) * (s.sprint ? 1.05 : 1);
      if (this.bobPhase > TAU * 64) this.bobPhase -= TAU * 64;
    }
    const bp = this.bobPhase;
    px += Math.sin(bp) * 0.0165 * bobAmt;
    py += (Math.abs(Math.cos(bp)) - 0.6) * 0.0125 * bobAmt;
    pz += Math.sin(bp * 2) * 0.0055 * bobAmt;
    rz += Math.sin(bp) * 0.031 * bobAmt;
    rx += Math.cos(bp * 2) * 0.014 * bobAmt;
    ry += Math.sin(bp + 0.6) * 0.019 * bobAmt;

    /* -------- weapon lag ---------------------------------------------- */
    const lagScale = lerp(1, 0.42, ads);
    const av = this._angVel;
    this.lag.step(
      dt,
      clamp(-av.yaw * 0.019, -0.05, 0.05) * lagScale,
      clamp(av.pitch * 0.014, -0.04, 0.04) * lagScale,
      clamp(-Math.abs(av.yaw) * 0.006, -0.03, 0.03) * lagScale
    );
    this.lagRot.step(
      dt,
      clamp(-av.pitch * 0.075, -0.24, 0.24) * lagScale,
      clamp(av.yaw * 0.085, -0.3, 0.3) * lagScale,
      clamp(-av.yaw * 0.055, -0.2, 0.2) * lagScale
    );
    px += this.lag.x;
    py += this.lag.y;
    pz += this.lag.z;
    rx += this.lagRot.x;
    ry += this.lagRot.y;
    rz += this.lagRot.z;

    /* -------- recoil + settle ----------------------------------------- */
    this.recPos.step(dt, 0, 0, 0);
    this.recRot.step(dt, 0, 0, 0);
    this.settle.step(dt, 0, 0, 0);
    px += this.recPos.x;
    py += this.recPos.y;
    pz += this.recPos.z;
    rx += this.recRot.x + this.settle.y;
    ry += this.recRot.y + this.settle.x;
    rz += this.recRot.z + this.settle.z;

    /* -------- jump / land --------------------------------------------- */
    this.jumpSpring.step(dt, 0);
    this.landSpring.step(dt, 0);
    py -= this.landSpring.x * 0.014 + this.jumpSpring.x * 0.006;
    rx -= this.landSpring.x * 0.05;

    /* -------- clip (reload / inspect / draw) -------------------------- */
    const res = this.clipResult;
    if (this.clip) {
      this.clipT += dt;
      const c = this.clip;
      const tt = clamp(this.clipT, 0, c.duration);
      c.sample(tt, res);
      for (const ev of c.events) {
        if (ev.t > this.clipPrevT && ev.t <= tt) this.onClipEvent?.(ev.name, c.name);
        if (this.clip !== c) break; // an event chained the next clip (a shell after a shell, the pump)
      }
      if (this.clip === c) this.clipPrevT = tt;
      px += res.pos[0];
      py += res.pos[1];
      pz += res.pos[2];
      rx += res.rot[0];
      ry += res.rot[1];
      rz += res.rot[2];
      if (this.clip === c && this.clipT >= c.duration) {
        this.stopClip();
      }
    }

    /* -------- compose -------------------------------------------------- */
    this.rig.position.set(
      this._basePos.x + px,
      this._basePos.y + py,
      this._basePos.z + pz
    );
    _e.set(rx, ry, rz, 'XYZ');
    _q.setFromEuler(_e);
    this.rig.quaternion.copy(this._baseQuat).multiply(_q);
    // The standalone preview harness pins the rig so the weapon can be framed
    // in its own space; everything downstream reads the composed transform.
    if (this.rigOverride) {
      this.rig.position.copy(this.rigOverride.position);
      this.rig.quaternion.copy(this.rigOverride.quaternion);
    }
    this.rig.updateMatrix();
    this.rig.updateMatrixWorld(true);

    /* -------- the gun turning in the hand (twirls) -------------------- */
    this._spinGun(w, res);

    /* -------- hands (first: the magazine can be held by one) ---------- */
    this._solveHands(w, res);

    /* -------- moving parts -------------------------------------------- */
    this._updateParts(w, dt, s, res);

    /* -------- the left gun of a pair ------------------------------------ */
    if (w.dual) this._placeTwin(w, dt, res);

    /* -------- reticle -------------------------------------------------- */
    this._updateReticle(w, ads);

    /* -------- viewmodel FOV ------------------------------------------- */
    const fovBase = 60;
    const targetFov = fovBase * lerp(1, def.viewFov, ads);
    if (Math.abs(vcam.fov - targetFov) > 1e-3) {
      vcam.fov = targetFov;
      vcam.updateProjectionMatrix();
    }
  }

  /* ---------------------------------------------------------------------- */

  _updateParts(w, dt, s, res) {
    const p = w.parts;
    if (w.def?.bow && p.limbTop) {
      const bp = this._bowP ?? this._bowNow(dt);
      p.limbTop.position.set(LIMB_ROOT[0], LIMB_ROOT[1], LIMB_ROOT[2]);
      p.limbTop.rotation.set(bp.flex, 0, 0);
      p.limbBot.position.set(LIMB_ROOT[0], -LIMB_ROOT[1], LIMB_ROOT[2]);
      p.limbBot.rotation.set(-bp.flex, 0, 0);
      placeSegment(p.stringTop, bp.tipTop, bp.nock);
      placeSegment(p.stringBot, bp.tipBot, bp.nock);
      p.arrow.position.copy(bp.nock);
      p.arrow.visible = !(this._bowGone > 0) && !s?.empty;
      this._bowP = null;
    }

    // SKYHAMMER: the next rocket's nose sits in the muzzle while one is loaded
    if (p.warhead) {
      p.warhead.position.set(0, 0.108, -0.44); // lowpoly ROCKET_BORE
      p.warhead.visible = !s?.empty;
    }

    // Bolt / slide cycle: a fast rearward stroke and a slightly slower return.
    if (this.boltCycle > 0) {
      const cycle = Math.max(0.045, (w.def.cycleTime ?? 60 / w.def.rpm) * 0.62);
      this.boltCycle = Math.max(0, this.boltCycle - dt / cycle);
    }
    const cyc = this.boltCycle;
    // 1 -> 0 over the cycle: out fast, back with a small bounce.
    const stroke = cyc > 0.55 ? (1 - cyc) / 0.45 : cyc / 0.55;
    const clipBolt = res.active ? res.parts.bolt : 0;
    const boltOff = Math.max(stroke, this.boltHold, clipBolt * this.boltHold);

    if (p.bolt) {
      p.bolt.position.set(
        w.model.nodes.boltRest.pos[0] + w.boltTravel.x * boltOff,
        w.model.nodes.boltRest.pos[1] + w.boltTravel.y * boltOff,
        w.model.nodes.boltRest.pos[2] + w.boltTravel.z * boltOff
      );
    }
    if (p.slide && w.hammer) {
      // the hammer falls on the shot and the thumb rolls it back to full cock
      p.slide.rotation.x = -HAMMER_FALL * boltOff;
    } else if (p.slide) {
      p.slide.position.set(
        w.model.nodes.slideRest.pos[0] + w.slideTravel.x * boltOff,
        w.model.nodes.slideRest.pos[1] + w.slideTravel.y * boltOff,
        w.model.nodes.slideRest.pos[2] + w.slideTravel.z * boltOff
      );
    }
    if (p.charging) {
      const pull = res.active ? res.parts.charge : 0;
      const rest = w.model.nodes.chargeRest.pos;
      p.charging.position.set(
        rest[0] + w.chargePull.x * pull,
        rest[1] + w.chargePull.y * pull,
        rest[2] + w.chargePull.z * pull
      );
    }
    if (p.pump) {
      // pump-action forend: slides back toward the receiver and home again
      const pull = res.active ? res.parts.pump : 0;
      const rest = w.model.nodes.pumpRest.pos;
      p.pump.position.set(rest[0], rest[1], rest[2] + PUMP_TRAVEL * pull);
    }
    if (p.boltHandle) {
      const lift = res.active ? res.parts.lift : 0;
      const draw = res.active ? res.parts.draw : 0;
      const pv = w.model.nodes.boltHandlePivot.pos;
      p.boltHandle.rotation.z = lift * BOLT_LIFT;
      p.boltHandle.position.set(pv[0], pv[1], pv[2] + draw * BOLT_DRAW);
    }
    if (p.trigger) {
      p.trigger.rotation.x = w.triggerPull * this.triggerT;
    }
    if (p.selector) {
      p.selector.rotation.x = lerp(-0.95, 0, clamp01(this.selectorLive ?? 1));
    }

    // Break-top: tip the barrel half on its hinge; the cylinder's rear face (the seat) goes with it.
    if (p.break) {
      p.break.rotation.x = -BREAK_OPEN * (res.active ? res.parts.brk : 0);
      _v.copy(w.magSeatPos).sub(w.breakPivot).applyQuaternion(p.break.quaternion).add(w.breakPivot);
      w.seatLive.copy(_v);
      w.seatQLive.copy(p.break.quaternion).multiply(w.magSeatQuat);
    } else {
      w.seatLive.copy(w.magSeatPos);
      w.seatQLive.copy(w.magSeatQuat);
    }

    // Magazine: seated, in the support hand, or hidden.
    if (p.magazine) {
      const inHand = res.active ? res.parts.mag : 0;
      this.magVisible = res.active ? res.parts.magVisible : true;
      // a loose shell (pump gun) only shows while it is in the hand
      p.magazine.visible = this.magVisible && (!w.model.looseRound || inHand > 0.5);
      if (inHand > 1e-4) {
        // Follow the support hand: the magazine is gripped by its spine.
        this._magFromHand(w, p.magazine, inHand);
      } else {
        p.magazine.position.copy(w.seatLive);
        p.magazine.quaternion.copy(w.seatQLive);
      }
    }
  }

  _magFromHand(w, magGroup, weight) {
    // The hand target is a WRIST in weapon space, so the magazine has to be
    // offset into the palm (about 62 mm along the hand's -Z, the metacarpal
    // axis) before the along-the-magazine offset — otherwise the mag is gripped
    // by thin air behind the hand.
    _q.copy(this._handQuatL);
    _v.copy(this._handPosL);
    if (w.breakPivot) {
      // revolver speed loader: pinched at the fingertips, kept square to the cylinder
      _v2.set(0, -0.012, -0.072).applyQuaternion(_q);
      _v.add(_v2);
      magGroup.position.lerpVectors(w.seatLive, _v, weight);
      magGroup.quaternion.copy(w.seatQLive);
      return;
    }
    _v2.set(0, w.magLen * 0.62, -0.062).applyQuaternion(_q);
    _v.add(_v2);
    magGroup.position.lerpVectors(w.seatLive, _v, weight);
    _q2.copy(w.seatQLive).slerp(_q, weight);
    magGroup.quaternion.copy(_q2);
  }

  /**
   * Twirls: the clip turns the gun about its trigger guard (the finger in it)
   * while the hand stays where the clip puts it. The arm solves to the rig, not
   * to the gun's group, so only the gun moves.
   */
  _spinGun(w, res) {
    const g = w.group;
    const on = res.active && (res.parts.spinX || res.parts.spinY || res.parts.spinZ);
    if (w.dual) {
      // each gun of a pair: its own kick, then the clip's twirl
      this._twinSpin(g, 1, res, on);
      return;
    }
    if (!on) {
      if (w._spun) {
        g.position.set(0, 0, 0);
        g.quaternion.identity();
        w._spun = false;
      }
      return;
    }
    w._spun = true;
    _e.set(res.parts.spinX, res.parts.spinY, res.parts.spinZ, 'XYZ');
    g.quaternion.setFromEuler(_e);
    // rotate about the pivot: p = pivot - R * pivot
    _v.copy(SPIN_PIVOT).applyQuaternion(g.quaternion);
    g.position.copy(SPIN_PIVOT).sub(_v);
  }

  /** Kick(side) · twirl, written into `obj`'s position/quaternion. */
  _twinSpin(obj, side, res, on) {
    if (on) {
      _e.set(res.parts.spinX, res.parts.spinY, res.parts.spinZ, 'XYZ');
      _q.setFromEuler(_e);
      _v.copy(SPIN_PIVOT).applyQuaternion(_q);
      _v2.copy(SPIN_PIVOT).sub(_v);
    } else {
      _q.identity();
      _v2.set(0, 0, 0);
    }
    _m2.compose(_v2, _q, _one);
    this._twinKickLocal(side, _pk, _qk);
    // kick about the grip, not the gun's origin
    _v.copy(SPIN_PIVOT).applyQuaternion(_qk);
    _pk.add(SPIN_PIVOT).sub(_v);
    _m3.compose(_pk, _qk, _one).multiply(_m2);
    _m3.decompose(obj.position, obj.quaternion, _v3);
  }

  /** Mirror a rig-space point into the left gun's rig-space spot. */
  _mirrorRigPoint(out) {
    out.applyMatrix4(this.rig.matrix);
    out.x = -out.x;
    _m.copy(this.rig.matrix).invert();
    return out.applyMatrix4(_m);
  }

  _mirrorRigDir(out) {
    out.applyQuaternion(this.rig.quaternion);
    out.x = -out.x;
    _q2.copy(this.rig.quaternion).invert();
    return out.applyQuaternion(_q2);
  }

  _placeTwin(w, dt, res) {
    const k = this._twinKick;
    const fall = dt / TWIN_KICK.time;
    k[0] = Math.max(0, k[0] - fall);
    k[1] = Math.max(0, k[1] - fall);
    const on = res.active && (res.parts.spinX || res.parts.spinY || res.parts.spinZ);
    // left gun local = kick(L)·twirl; world = anchor · S · rig · local
    const t = w.twin;
    this._twinSpin(t, 0, res, on);
    _m2.compose(t.position, t.quaternion, _one);
    t.matrix.copy(MIRROR_X).multiply(this.rig.matrix).multiply(_m2);
    t.updateMatrixWorld(true);
    t.visible = w.group.visible;
    for (let i = 0; i < w.twinPairs.length; i++) {
      const [a, b] = w.twinPairs[i];
      b.position.copy(a.position);
      b.quaternion.copy(a.quaternion);
      b.scale.copy(a.scale);
      b.visible = a.visible;
    }
    // the left hand on the left gun's grip: the right hand's target with the
    // LEFT kick, reflected (pos, and the finger/back axes)
    const gR = w.gripR;
    this._twinKickLocal(0, _pk, _qk);
    _v.copy(SPIN_PIVOT).applyQuaternion(_qk);
    _pk.add(SPIN_PIVOT).sub(_v);
    this._handPosL.fromArray(gR.pos).applyQuaternion(_qk).add(_pk);
    this._mirrorRigPoint(this._handPosL);
    const f = this._lhandFinger;
    const b = this._lhandBack;
    _v.fromArray(gR.finger ?? [0, -0.35, -0.94]).applyQuaternion(_qk);
    this._mirrorRigDir(_v).toArray(f);
    _v.fromArray(gR.back ?? [0.95, 0.25, 0.18]).applyQuaternion(_qk);
    this._mirrorRigDir(_v).toArray(b);
    handBasis(this._handQuatL, f, b);
    _v.copy(this.shoulderR);
    _v.x = -_v.x;
    _q.copy(this.rig.quaternion).invert();
    this.armL.shoulder.copy(_v.sub(this.rig.position).applyQuaternion(_q));
    this.armL.root.visible = true;
    if (this.armL.pose !== this.armR.pose) this.armL.setPose(this.armR.pose);
    this.armL.solve(this._handPosL, this._handQuatL);
    if (this.armR.pose === 'grip') this.armL.setTrigger(this.triggerT);
  }

  _solveHands(w, res) {
    // Shoulders are body-fixed: express the camera-space anchor in rig space.
    _q.copy(this.rig.quaternion).invert();
    _v.copy(this.shoulderR).sub(this.rig.position).applyQuaternion(_q);
    this.armR.shoulder.copy(_v);
    _v.copy(w.shoulderL ?? this.shoulderL).sub(this.rig.position).applyQuaternion(_q);
    this.armL.shoulder.copy(_v);

    // ---- shooting hand: welded to the grip ----
    const gR = w.gripR;
    if (res.active && res.rhand.weight > 0.5) {
      // off the grip: working the bolt
      const r = res.rhand;
      this._handPos.fromArray(r.pos);
      handBasis(this._handQuat, r.finger, r.back);
      if (r.pose !== this.armR.pose) this.armR.setPose(r.pose);
      this.armR.solve(this._handPos, this._handQuat);
      if (r.pose === 'grip') this.armR.setTrigger(0);
    } else {
      const rp = (res.active && res.parts.rpose) || w.rpose || 'grip';
      if (this.armR.pose !== rp) this.armR.setPose(rp);
      this._handPos.fromArray(gR.pos);
      handBasis(this._handQuat, gR.finger ?? [0, -0.35, -0.94], gR.back ?? [0.95, 0.25, 0.18]);
      if (w.dual) {
        // the hand rides its gun's kick
        this._twinKickLocal(1, _pk, _qk);
        _v.copy(SPIN_PIVOT).applyQuaternion(_qk);
        _pk.add(SPIN_PIVOT).sub(_v);
        this._handPos.applyQuaternion(_qk).add(_pk);
        this._handQuat.premultiply(_qk);
      }
      this.armR.solve(this._handPos, this._handQuat);
      if (rp === 'grip') this.armR.setTrigger(this.triggerT);
    }
    // a gauntlet: the hand is inside it
    this.armR.root.visible = !w.def?.gauntlet;
    if (w.dual) return; // the left hand is placed with the left gun (_placeTwin)

    // ---- support hand: grip, or wherever the clip puts it ----
    const gL = w.gripL;
    let pos = gL.pos;
    let finger = gL.finger ?? [0.82, 0.5, -0.28];
    let back = gL.back ?? [-0.5, 0.32, -0.8];
    let pose = w.lhandPose ?? (w.oneHand ? 'cup' : 'clamp');
    if (res.active && res.lhand.weight > 0.5) {
      pos = res.lhand.pos;
      finger = res.lhand.finger;
      back = res.lhand.back;
      pose = res.lhand.pose;
      // Back on the handguard: the thumb-side hand's own fitted grip, not the
      // authored clamp (which on this hand reads as a bare floating block).
      if ((pose === 'clamp' || pose === 'wrap') && w.armL) pose = w.lhandPose;
    }
    // The pistol is held one-handed: the support hand only shows while a clip
    // actually uses it (reload, inspect), never on the grip.
    // the bow: the left hand hooks the string at the nock and draws it
    if (w.def?.bow && !(res.active && res.lhand.weight > 0.5)) {
      const bp = (this._bowP = this._bowNow(this._dtLast ?? 1 / 60));
      pos = this._bowL ??= [0, 0, 0];
      pos[0] = bp.nock.x - 0.006;
      pos[1] = bp.nock.y - 0.03;
      pos[2] = bp.nock.z + 0.045;
      finger = [0.05, 0.25, -0.97];
      back = [-0.97, 0.1, 0.1];
      pose = 'clamp';
    }
    const showL = !w.oneHand || (res.active && res.lhand.weight > 0.5);
    this.armL.root.visible = showL;
    if (!showL) return;
    this._handPosL.set(pos[0], pos[1], pos[2]);
    handBasis(this._handQuatL, finger, back);
    if (pose !== this.armL.pose) this.armL.setPose(pose);
    this.armL.solve(this._handPosL, this._handQuatL);
  }

  /**
   * The collimated dot.
   *
   * A red dot sight is a collimator: the reticle sits at optical infinity along
   * the tube axis, so its apparent direction from the eye is the tube axis —
   * independent of where the eye is. Reproducing that exactly (rather than
   * gluing a sprite to the glass) is why the dot stays on target while the
   * weapon sways, and why it vignettes out when you look through the tube from
   * an angle.
   */
  _updateReticle(w, ads) {
    const optic = w.optic;
    if (!optic) {
      this.reticle.visible = false;
      return;
    }
    // Optic axis and lens centre, both in camera space. The weapon group is a
    // child of the rig which is a child of the anchor, so camera space is just
    // the rig transform applied to the weapon-local values — no inverses, no
    // allocation.
    _v.fromArray(optic.center).applyQuaternion(this.rig.quaternion).add(this.rig.position);
    _v3.set(0, 0, -1).applyQuaternion(this.rig.quaternion).normalize();

    // Where the axis ray from the eye crosses the lens plane.
    const s = _v.dot(_v3);
    if (s <= 0.02) {
      this.reticle.visible = false;
      return;
    }
    _v2.copy(_v3).multiplyScalar(s); // dot position in camera space
    // Vignette: how far off the lens centre the apparent dot lands.
    const offX = _v2.x - _v.x;
    const offY = _v2.y - _v.y;
    const off = Math.hypot(offX, offY);
    const apertureR = optic.apertureR ?? 0.01;
    let alpha = 1 - smootherstep(apertureR * 0.5, apertureR * 1.05, off);
    alpha *= lerp(0.55, 1, ads); // brighter once the eye is behind the glass

    if (alpha <= 0.01) {
      this.reticle.visible = false;
      return;
    }
    this.reticle.visible = true;
    this.reticle.position.copy(_v2);
    this.reticle.lookAt(this.anchor.getWorldPosition(_v));
    /**
     * SIZE. Angular, so it is FOV-independent within a stance — but not constant
     * across stances, because the requirement is a fixed number of PIXELS.
     *
     * A geometrically honest 2 MOA emitter subtends 0.58 mrad, which at the
     * viewmodel camera's 0.97 mrad/px (60 deg over 1080 px) is 0.6 px: a dead
     * subpixel, which is exactly what the old 0.0012 rad dot measured as. Every
     * shipped red dot cheats this, and cheats it in the same direction — the
     * reticle is drawn at a legible size and grows as you come into the glass,
     * because that is the perceptual experience of putting your eye behind a
     * collimator. So:
     *   hipfire  0.00385 rad -> 4.0 px radius,  7.9 px dot
     *   ADS      0.00655 rad -> 7.9 px radius, 15.7 px dot   (0.83 mrad/px)
     * with the halo at 1.6x and the segmented ring at 3.2x, both scaled off the
     * same number so the reticle never changes shape.
     */
    this._reticleStyle(this.active?.model?.reticle);
    const coreR = s * lerp(0.00385, 0.00655, ads);
    this.dotCore.scale.setScalar(coreR);
    this.dotRim.scale.setScalar(coreR);
    this.dotHalo.scale.setScalar(coreR);
    this.dotRing.scale.setScalar(coreR);
    this.dotCore.material.opacity = alpha;
    this.dotRim.material.opacity = alpha * 0.8;
    this.dotRing.material.opacity = alpha;
    // The halo is a bloom seed, not a glow: 6% at 1.6x the core radius adds ~1 px
    // of soft falloff and nothing else.
    this.dotHalo.material.opacity = alpha * 0.06;
  }

  /** Dress the sight's reticle for the active weapon's skin ({ color, shape } or null = red dot). */
  _reticleStyle(spec) {
    const shape = spec?.shape === 'chevron' ? 'chevron' : 'dot';
    const color = spec?.color ?? 0xff1206;
    const key = `${shape}:${color}`;
    if (key === this._styleKey) return;
    this._styleKey = key;
    const st = this._styles[shape];
    const m = this._mats;
    this.dotCore.geometry = st.core;
    this.dotRim.geometry = st.rim;
    this.dotCore.material = m.reticle(color, 0.95);
    this.dotRing.material = m.reticle(color, 0.95 * 0.5);
    this.dotHalo.material = m.reticle(spec ? color : 0xff2a0c, 0.34);
  }

  /* ====================================================================== */
  /*  world-space queries for firing                                        */
  /* ====================================================================== */

  /** Muzzle position in WORLD space (for the flash and the shell). */
  muzzleWorld(out) {
    const w = this.active;
    if (!w) return out.set(0, 0, 0);
    w.group.updateMatrixWorld();
    const g = w.twin && this.twinSide === 0 ? w.twin : w.group;
    out.copy(w.muzzle).applyMatrix4(g.matrixWorld);
    // viewScene space == world space because the anchor tracks the camera.
    return out;
  }

  ejectWorld(out) {
    const w = this.active;
    if (!w) return out.set(0, 0, 0);
    w.group.updateMatrixWorld();
    out.copy(w.eject).applyMatrix4(w.group.matrixWorld);
    return out;
  }

  /** A revolver chamber's mouth at the rear of the (tipped) cylinder, in world space. */
  chamberWorld(out, i, dirOut) {
    const w = this.active;
    if (!w) return out.set(0, 0, 0);
    w.group.updateMatrixWorld();
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    out.set(Math.cos(a) * 0.0115, Math.sin(a) * 0.0115, 0.004).applyQuaternion(w.seatQLive).add(w.seatLive);
    out.applyMatrix4(w.group.matrixWorld);
    // out of the rear of the cylinder (seat +z), in world space
    if (dirOut) dirOut.set(0, 0, 1).applyQuaternion(w.seatQLive).transformDirection(w.group.matrixWorld);
    return out;
  }

  ejectVelocity(out, speed = 2.6) {
    const w = this.active;
    if (!w) return out.set(0, 0, 0);
    out.copy(w.ejectDir).transformDirection(w.group.matrixWorld).multiplyScalar(speed);
    return out;
  }

  /** Bore direction in world space. */
  boreDir(out) {
    const w = this.active;
    if (!w) return out.set(0, 0, -1);
    const g = w.twin && this.twinSide === 0 ? w.twin : w.group;
    out.set(0, 0, -1).transformDirection(g.matrixWorld).normalize();
    return out;
  }

  dispose() {
    for (const w of this.weapons.values()) {
      for (const m of w.meshes) m.geometry.dispose();
    }
    this.weapons.clear();
    this.armLStd.dispose();
    this.armLThumb.dispose();
    this.armR.dispose();
    for (const g of this._reticleGeo) g.dispose();
    this.anchor.removeFromParent();
  }
}

function applyNode(obj, node) {
  obj.position.fromArray(node.pos);
  if (node.rot) obj.rotation.fromArray(node.rot);
}
