/**
 * Damage that comes from an ability rather than a round: what the duel /
 * party host checks a claim with that weapon id against (reach, cap).
 */
import { GALE } from './gale.js';
import { PUNCH, SLAM } from './impact.js';
import { MAUL_ABILITIES } from './maul.js';
import { BLADE_ABILITIES } from './blade.js';

export const ABILITIES = { gale: GALE, punch: PUNCH, slam: SLAM, ...MAUL_ABILITIES, ...BLADE_ABILITIES };

/** what the VOLTMAUL / KAGEBLADE kits send as a 'fire' (others draw and hear these, not a gunshot) */
export const KIT_MOVES = new Set([...Object.keys(MAUL_ABILITIES), ...Object.keys(BLADE_ABILITIES), 'parry', 'spin', 'charge', 'mfly', 'mdive', 'mult']);
