# Sound effects (CC0 1.0 unless noted)

Gunshots (trimmed to the shot, high-passed, faded, peak-normalised, MP3):

| file | source recording |
|---|---|
| rifle.mp3 | AR-15, D_32P.wav |
| smg.mp3 | Carl Gustav M45, G_31P.wav |
| pistol.mp3 | Walther PPQ, X_39P.wav |
| shotgun.mp3 | Benelli Nova, O_21P.wav |
| sniper.mp3 | Tikka T3 .30-06, W_29P.wav |

From **The Free Firearm Sound Library** — CC0.
https://opengameart.org/content/the-free-firearm-sound-library

Footsteps are synthesised in code (src/audio/synth.js `synthStep`), not recorded.

Blasts and the orbital laser (mono MP3) from **Sci-Fi Sounds** by Kenney — CC0.
https://opengameart.org/content/sci-fi-sounds (www.kenney.nl)

| file | source |
|---|---|
| boom_low.mp3 | lowFrequency_explosion_000.ogg |
| boom_crunch.mp3, boom_crunch2.mp3 | explosionCrunch_004.ogg, explosionCrunch_002.ogg |
| laser_fire.mp3 | laserLarge_000.ogg |
| laser_roar.mp3 | thrusterFire_000.ogg |
| laser_hum.mp3 | forceField_000.ogg |
| laser_impact.mp3 | lowFrequency_explosion_001.ogg |

Kill / headshot sounds (public/sfx/ui, trimmed, faded, normalised, mono MP3):

| file | source |
|---|---|
| chime_kill.mp3, chime_final.mp3, chime_head.mp3 | bell_02.ogg, glass_04.ogg, glass_01.ogg — **100 CC0 SFX** (CC0) https://opengameart.org/content/100-cc0-sfx |
| impact_kill.mp3, impact_final.mp3, impact_head.mp3 | metal_02.ogg, gong_02.ogg, metal_03.ogg — **100 CC0 SFX** (CC0) |
| arcade_kill.mp3, arcade_final.mp3, arcade_head.mp3 | sfx_coin_double2.wav, sfx_sounds_fanfare1.wav, sfx_sounds_Blip2.wav — **The Essential Retro Video Game Sound Effects Collection [512 sounds]** by Juhani Junkala (CC0) https://opengameart.org/content/512-sound-effects-8-bit-style |

The NEON pack and the body-hit tick are synthesised in code (src/audio/killsounds.js).

Reload sounds (mono MP3, re-encoded; the game plays slices of them on the reload animation's events):

| file | source |
|---|---|
| reload_mag.mp3 | m16m203_re.wav, supplied by the project owner (magazine change) |
| reload_charge.mp3 | supplied by the project owner (charging handle pull and release), level -4 dB |

These two are not from the CC0 libraries above; their licence is the owner's to confirm.
Until they decode, synthesised versions play (src/audio/mech.js).

Knife swings (mono MP3, re-encoded), supplied by the project owner; licence is the owner's to confirm:

| file | source |
|---|---|
| knife_light.mp3 | konpeito_sound knife_swish02 (261130), +1.2 dB |
| knife_heavy.mp3 | musicholder sword sound (260274), leading silence trimmed, tail faded, +6 dB |

| reload_rifle.mp3 | rifle reload (ElevenLabs-generated), supplied by the project owner, level -2 dB |

CC0 reload sounds (OpenGameArt), peak-normalised mono MP3:

| file | source |
|---|---|
| reload_smg.mp3 | reload.wav, "Handgun Reload Sound Effect" by zer0_sol — https://opengameart.org/content/handgun-reload-sound-effect |
| reload_shotgun.mp3 | shotguncock.wav, "Gun Reload Sounds" by SpringySpringo — https://opengameart.org/content/gun-reload-sounds |

| bolt_sniper.mp3 | dennish18 "sniper rifle" (129927), bolt cycle 0.46-1.46 s only, supplied by the project owner |

Balisong clacks (public/sfx/bf; one snap each, sliced from the Freesound previews, high-passed, faded, mono MP3), all **CC0** on Freesound:

| file | source |
|---|---|
| bf/clack1.mp3 | "lock_blade_knife_close_01.wav" by zavok — https://freesound.org/people/zavok/sounds/189206/ |
| bf/clack2.mp3 | "knife_opening.wav" by 1urker — https://freesound.org/people/1urker/sounds/447630/ |
| bf/clack3.mp3 | "flip knife.wav" by ExplosiveVFX — https://freesound.org/people/ExplosiveVFX/sounds/455437/ |
| bf/clack4.mp3 | "SW604 Knife Flick" by Rolly-SFX — https://freesound.org/people/Rolly-SFX/sounds/528710/ |

The fast spin's whir reuses knife_light.mp3, pitched up.

| bf/equip.mp3 | the balisong's draw, from a screen recording supplied by the project owner (0.92-1.62 s, high-passed, faded, +13.6 dB); licence is the owner's to confirm |
| bf/inspect.mp3 | the balisong's inspect, from a screen recording supplied by the project owner (0.44-4.64 s, delayed 1.985 s so its last ring meets the final flick open, +9 dB); licence is the owner's to confirm |
| bf/ret.mp3 | the balisong's left-click return flourish, from a screen recording supplied by the project owner (0.40-1.36 s, +18 dB, limited); licence is the owner's to confirm |
| bf/heavy.mp3 | the balisong's heavy flourish, cut and re-timed from bf/ret.mp3 (the owner's recording above); licence is the owner's to confirm |
