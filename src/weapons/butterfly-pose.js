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
};
// s: the blade against handle a (0 open, PI shut); b: handle b against the blade (the same).
// Handle a stays in the fist (a = -s), so only the blade and handle b swing.
