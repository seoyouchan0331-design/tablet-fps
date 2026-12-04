/** The butterfly knife's hand poses, keyed in Blender (tools/blender/butterfly_anim.py, via tools/butterfly-poses.mjs). */
import { scr as scrAt, aim } from './knife-clips.js';

// the knife is drawn half as big again (skin size 1.5): every pose sits back to match
export const scr = (u, v, d) => scrAt(u, v, d * 1.45);

// poses: [where pin a is on screen (u, v, depth)], handle a: where the knife's tip would point open, which way its edge faces
export const POSE = {
  idle: [scr(0.585, 0.82, 0.28), aim([-0.88, 0.1, -0.46], [-0.08, -1, 0.1])], // low right, tip in to the left and a little up, edge down (as the reference rests)
  stab1: [scr(0.64, 0.6, 0.36), aim([-0.5, 0.35, -0.79], [0, -1, 0])], // straight ahead, arm out
  hold1: [scr(0.74, 0.68, 0.31), aim([-0.6, 0.3, -0.74], [0, -1, 0.1])], // drawn back a little, still pointing in
  wind2: [scr(0.7, 0.95, 0.273), aim([-0.3, -0.6, -0.75], [0.2, -0.3, 0.9])], // whipped down under (the blur)
  stab2: [scr(0.6, 0.72, 0.298), aim([-0.4, 0.82, -0.4], [-0.85, -0.3, -0.4])], // up from below, blade up and to the left
  stab3: [scr(0.46, 0.58, 0.397), aim([-0.6, 0.25, -0.76], [0, -1, 0.05])], // lunging in across the middle, arm long
  palm: [scr(0.72, 0.56, 0.31), aim([-0.35, 0.9, -0.25], [-0.9, -0.35, 0.1])], // palm turned up, the knife stood up and tipped left
  shut: [scr(0.72, 0.62, 0.285), aim([-0.15, 0.95, -0.25], [-1, 0.1, 0])], // shut in the fist, upright
  show: [scr(0.76, 0.64, 0.285), aim([0.02, 1, -0.12], [-1, 0, 0])], // open, stood up on show, flat to us
  hwind: [scr(0.12, 0.05, 0.211), aim([-0.3, 0.75, 0.6], [0.1, 0.6, -0.8])], // heavy: swung out high left
  heavy: [scr(0.56, 0.6, 0.372), aim([-0.4, 0.25, -0.88], [0, -1, 0])], // heavy: in to the hilt, dead ahead
  palmL: [scr(0.62, 0.5, 0.31), aim([0.35, 0.88, -0.3], [-0.9, 0.38, 0.1])], // the wrist rolled the other way, knife stood up
  look: [scr(0.68, 0.55, 0.27), aim([-0.2, 0.95, 0.2], [-0.95, -0.2, -0.1])], // shut, held up and turned to look at
  look2: [scr(0.66, 0.55, 0.27), aim([0.25, 0.95, 0.1], [0.3, -0.1, 0.95])], // the same, turned over
  // the swings (left click combo, heavy). aim(tip, edge): the edge leads a cut
  guard: [scr(0.7, 0.74, 0.3), aim([-0.6, 0.4, -0.7], [0.05, -1, 0.3])], // between swings: low right, point in and up
  jabBack: [scr(0.7, 0.78, 0.27), aim([-0.6, 0.4, -0.7], [0.05, -1, 0.35])], // drawn back a touch
  jab: [scr(0.6, 0.62, 0.37), aim([-0.45, 0.42, -0.79], [0.05, -1, 0.3])], // driven straight in at the crosshair
  jabDeep: [scr(0.59, 0.61, 0.39), aim([-0.42, 0.4, -0.81], [0.05, -1, 0.3])], // sunk a little past
  s2wind: [scr(0.9, 0.5, 0.28), aim([0.3, 0.65, -0.7], [-1, 0, -0.35])], // cocked out to the right, edge facing left
  s2cut: [scr(0.55, 0.57, 0.37), aim([-0.1, 0.65, -0.75], [-1, -0.05, 0])], // through the middle, edge leading left
  s2end: [scr(0.25, 0.68, 0.31), aim([-0.6, 0.45, -0.66], [-0.55, -0.25, 0.8])], // carried through, low left, the wrist rolled over
  s2rest: [scr(0.42, 0.76, 0.3), aim([-0.6, 0.4, -0.7], [0.05, -1, 0.3])], // recovered, a little left of centre
  s3wind: [scr(0.26, 0.84, 0.28), aim([-0.45, 0.55, -0.7], [1, 0.2, 0])], // low left, edge turned to the right
  s3cut: [scr(0.55, 0.55, 0.37), aim([0.1, 0.65, -0.75], [1, 0.1, 0.05])], // up through the middle, edge leading right
  s3end: [scr(0.84, 0.34, 0.3), aim([0.5, 0.6, -0.62], [0.7, 0.3, 0.6])], // high right, carried through
  hraise: [scr(0.8, 0.5, 0.26), aim([-0.1, 0.9, -0.4], [-0.3, 0.2, -0.93])], // knife brought up
  hwindUp: [scr(0.88, 0.14, 0.24), aim([0.35, 0.85, 0.35], [-0.65, -0.3, -0.7])], // high right over the shoulder, edge facing down-left
  hcut: [scr(0.52, 0.56, 0.37), aim([-0.6, 0.45, -0.66], [-0.6, -0.8, 0])], // down through the middle at full reach
  hend: [scr(0.24, 0.9, 0.31), aim([-0.72, 0.15, -0.68], [-0.3, -0.9, 0.3])], // followed through low left
  // the left click combo, after a reference clip: a thrust, an upward diagonal, a flat sweep
  v1back: [scr(0.86, 0.9, 0.25), aim([-0.4, 0.2, -0.9], [0.05, -1, 0.2])], // pulled back low right
  v1stab: [scr(0.7, 0.64, 0.4), aim([-0.8, 0.12, -0.58], [0.05, -1, 0.1])], // driven in at the crosshair, arm long
  v1hold: [scr(0.73, 0.66, 0.38), aim([-0.78, 0.12, -0.6], [0.05, -1, 0.1])], // held out a moment
  v2wind: [scr(0.3, 0.88, 0.27), aim([0.1, 0.85, -0.5], [1, 0, 0.2])], // swung down low left, the knife up, edge to the right
  v2cut: [scr(0.55, 0.5, 0.36), aim([0.2, 0.9, -0.4], [0.95, -0.1, 0.3])], // up through the middle, edge leading
  v2end: [scr(0.63, 0.46, 0.31), aim([0.08, 1, -0.1], [-1, 0.05, 0])], // stood up in the middle, flat to us
  v3wind: [scr(0.4, 0.55, 0.36), aim([-1, 0.1, -0.2], [0.1, 0, -1])], // carried out left, pointing left, edge ahead
  v3mid: [scr(0.52, 0.52, 0.42), aim([0, 0.1, -1], [1, 0, 0])], // swept round through dead ahead, edge leading right
  v3end: [scr(0.88, 0.56, 0.32), aim([1, 0.1, -0.3], [0.3, -0.1, 0.95])], // carried on out right
  // heavy (two hands): a twist, drawn back low, driven dead ahead with the other hand on the fist
  hpre: [scr(0.66, 0.8, 0.27), aim([-0.7, 0.25, -0.67], [0.1, 0.95, 0.2])], // the wrist twisted, palm up
  hback: [scr(0.72, 0.92, 0.22), aim([-0.15, 0.3, -0.94], [0.05, -1, 0.3])], // pulled back low right, point ahead
  hthrust: [scr(0.55, 0.68, 0.36), aim([-0.32, 0.3, -0.9], [0.05, -1, 0.3])], // driven in, both hands, at the crosshair
  hthrust2: [scr(0.54, 0.67, 0.38), aim([-0.3, 0.28, -0.91], [0.05, -1, 0.3])], // leaned on a little more
  hlowL: [scr(0.4, 0.74, 0.31), aim([-1, 0.1, -0.2], [0, -1, 0.1])], // snapped down left, flat to us
  hlowL2: [scr(0.42, 0.7, 0.31), aim([-0.5, 0.85, -0.1], [-0.85, -0.5, 0])], // the wrist rolled up for the flip back
  hmid: [scr(0.58, 0.64, 0.3), aim([-1, 0, -0.1], [0, -1, 0])], // to the middle, open hand: the fan
  hfanR: [scr(0.66, 0.58, 0.31), aim([-0.9, 0.2, -0.3], [0.1, -0.9, 0.4])], // carried up and right, tilted
  // inspect: a turn of the wrist sets each flip in its own plane
  insA: [scr(0.66, 0.55, 0.3), aim([-0.15, 0.95, -0.25], [-0.75, -0.1, -0.65])], // stood up, flat three-quarters to us
  insA2: [scr(0.63, 0.5, 0.3), aim([0.15, 0.95, -0.25], [-0.35, -0.05, -0.93])], // rolled: nearly side on
  insB: [scr(0.6, 0.52, 0.32), aim([-0.3, 0.6, -0.75], [-0.9, -0.2, 0.4])], // turned in: the flip goes toward and away from us
  insT: [scr(0.62, 0.48, 0.29), aim([0, 1, 0.05], [-0.8, 0, -0.6])], // twirl, tilted
  insT2: [scr(0.56, 0.4, 0.3), aim([-0.3, 0.9, 0.2], [-0.7, -0.1, 0.7])], // twirl, carried up and left, tilted the other way
  insC: [scr(0.67, 0.6, 0.31), aim([-0.5, 0.5, -0.7], [-0.6, -0.1, 0.8])], // pointing away: the flip comes up over toward us
  showB: [scr(0.74, 0.62, 0.285), aim([-0.05, 1, -0.1], [0.4, 0, 0.92])], // the blade turned to show its other side
  // inspect, after the reference combo
  insLeft: [scr(0.66, 0.6, 0.3), aim([-1, 0.1, -0.2], [0, -1, 0.1])], // lying left, palm down, flat to us
  insUp: [scr(0.7, 0.55, 0.3), aim([0, 1, -0.15], [-1, 0, -0.2])], // stood straight up, flat to us
  insDown: [scr(0.66, 0.64, 0.3), aim([-0.95, -0.25, -0.2], [-0.25, 0.95, 0.1])], // the wrist rolled down, pointing down left
  fanPalm: [scr(0.64, 0.5, 0.3), aim([-1, 0, -0.1], [0, -1, 0])], // the fan: open hand up, the knife spinning flat to us
  fanPalm2: [scr(0.58, 0.44, 0.31), aim([-0.9, 0.2, -0.3], [0.1, -0.9, 0.4])], // the fan carried up and left, tilted
  insUpSide: [scr(0.7, 0.52, 0.3), aim([0.05, 1, -0.1], [0.15, 0, 0.99])], // stood up side on (we see its back)
  pUL: [scr(0.66, 0.5, 0.3), aim([-0.5, 0.85, -0.1], [-0.85, -0.5, 0])], // up and left, flat to us
  insDownV: [scr(0.65, 0.62, 0.3), aim([-0.85, -0.4, -0.3], [-0.4, 0.9, 0.1])], // hanging straight down
  fanY: [scr(0.6, 0.42, 0.31), aim([-0.35, 0.9, -0.25], [-0.9, -0.35, 0.1])], // the fan opened out to a Y, up and a little left
  fistDown: [scr(0.68, 0.64, 0.28), aim([-0.45, -0.15, -0.88], [0.15, -1, 0])], // the wrist dropped, the knife hidden behind it
  insLeftEdge: [scr(0.64, 0.58, 0.3), aim([-1, 0.05, -0.15], [0, 0.1, 1])], // lying left, edge on to us
  pFlat: [scr(0.65, 0.55, 0.3), aim([-0.35, 0.9, -0.25], [-0.9, -0.35, -0.2])], // turned over, pointing right
  diag: [scr(0.62, 0.5, 0.31), aim([-0.75, 0.5, -0.45], [0.5, 0.85, 0.1])], // the fan on the diagonal, tilted
  alignV: [scr(0.66, 0.46, 0.29), aim([0, 1, -0.05], [-1, 0, 0])], // lined up dead straight, upright
  finale: [scr(0.68, 0.6, 0.27), aim([0.04, 1, -0.08], [-1, 0.04, -0.05])], // snapped shut upright in the fist, lined up dead straight
  finale2: [scr(0.68, 0.59, 0.27), aim([0.12, 0.99, -0.06], [-0.99, 0.12, -0.05])], // settled a hair over
};
// s: the blade against handle a (0 open, PI shut); b: handle b against the blade (the same).
// Handle a stays in the fist (a = -s), so only the blade and handle b swing.
