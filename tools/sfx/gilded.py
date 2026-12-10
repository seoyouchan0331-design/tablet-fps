"""GILDED EDGE kill sounds, synthesised: python3 tools/sfx/gilded.py public/sfx/skins

  gilded_kill   a blade drawn (ringing steel 'shing') and a quick gold sparkle on top
  gilded_final  the 5th kill: a rising swell into a heavier shing and a ringing gold chord
  gilded_head   a headshot: a short bright 'ting'
  gilded_shatter the finisher: a cut, then a gold statue bursting into ringing shards

Each kill plays a step higher (audio/killsounds.js killRate), so the base pitch sits low enough to climb.
Writes 44.1 kHz mono mp3 (ffmpeg)."""
import os
import subprocess
import sys
import wave

import numpy as np

SR = 44100
rng = np.random.default_rng(7)


def t_(dur):
    return np.arange(int(dur * SR)) / SR


def env(t, a, d):
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)


def bell(f, dur, d, gain=1.0, ratios=(1, 2.76, 5.4, 8.93), weights=(1, 0.45, 0.22, 0.1)):
    """Inharmonic metal: a struck bar/blade."""
    t = t_(dur)
    out = np.zeros_like(t)
    for r, w in zip(ratios, weights):
        out += w * np.sin(2 * np.pi * f * r * t + rng.uniform(0, 6)) * np.exp(-t / (d / (0.6 + 0.4 * r)))
    return gain * out * np.minimum(1, t / 0.0015)


def sweep_noise(dur, f0, f1, q=6.0):
    """Noise through a resonant band-pass gliding f0 -> f1 (the scrape of the draw)."""
    n = int(dur * SR)
    x = rng.standard_normal(n)
    y = np.zeros(n)
    y1 = y2 = 0.0
    for i in range(n):
        f = f0 * (f1 / f0) ** (i / n)
        w = 2 * np.pi * f / SR
        alpha = np.sin(w) / (2 * q)
        b0, a1, a2 = alpha, -2 * np.cos(w), 1 - alpha
        a0 = 1 + alpha
        yi = (b0 * x[i] - b0 * (x[i - 2] if i > 1 else 0) - a1 * y1 - a2 * y2) / a0
        y2, y1 = y1, yi
        y[i] = yi
    return y


def place(out, sig, at, gain=1.0):
    i = int(at * SR)
    j = min(len(out), i + len(sig))
    out[i:j] += gain * sig[: j - i]


def finish(x, peak=0.89):
    fade = 900
    x[-fade:] *= np.linspace(1, 0, fade) ** 2
    return x * peak / np.max(np.abs(x))


def shing(dur=0.9, f=1180, scrape=0.13):
    out = np.zeros(int(dur * SR))
    s = sweep_noise(scrape, 2600, 9000, q=5)
    s *= np.linspace(0.2, 1, len(s)) ** 1.5
    place(out, s, 0.0, 0.5)
    place(out, bell(f, dur - scrape * 0.6, 0.55, ratios=(1, 2.76, 5.4, 8.93, 13.3), weights=(1, 0.55, 0.3, 0.16, 0.08)), scrape * 0.6, 0.9)
    # weight under the steel
    t = t_(0.09)
    place(out, np.sin(2 * np.pi * 96 * t) * env(t, 0.002, 0.03), scrape * 0.6, 0.55)
    return out


def note(f, dur, d):
    t = t_(dur)
    return (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(2 * np.pi * 3.01 * f * t)) * env(t, 0.002, d)


def kill():
    out = shing(0.95)
    for k, f in enumerate((1318.5, 1975.5, 2637.0)):          # E6 B6 E7: the sparkle
        place(out, note(f, 0.5, 0.12), 0.1 + 0.045 * k, 0.32)
    return finish(out)


def final():
    dur = 1.8
    out = np.zeros(int(dur * SR))
    sw = sweep_noise(0.32, 500, 6000, q=3)
    sw *= np.linspace(0, 1, len(sw)) ** 2.2
    place(out, sw, 0.0, 0.45)
    place(out, shing(1.45, f=880, scrape=0.1), 0.26, 1.0)
    t = t_(1.4)
    trem = 1 + 0.25 * np.sin(2 * np.pi * 7 * t)
    for f in (659.3, 830.6, 987.8, 1318.5):                    # E5 G#5 B5 E6: the gold chord
        place(out, note(f, 1.4, 0.45) * trem, 0.3, 0.3)
    for k, f in enumerate((1975.5, 2489.0, 2960.0, 3951.1)):   # a sparkle run up
        place(out, note(f, 0.4, 0.1), 0.34 + 0.05 * k, 0.2)
    return finish(out)


def head():
    out = bell(2480, 0.42, 0.2, ratios=(1, 2.1, 3.9), weights=(1, 0.4, 0.15))
    place(out, note(3729.3, 0.3, 0.07), 0.012, 0.35)
    return finish(out, 0.8)


def shatter():
    dur = 1.7
    out = np.zeros(int(dur * SR))
    place(out, shing(0.7, f=1480, scrape=0.07), 0.0, 0.7)              # the cut
    t = t_(0.5)
    place(out, np.sin(2 * np.pi * 58 * t) * env(t, 0.003, 0.12), 0.1, 0.9)   # the statue gives way
    burst = rng.standard_normal(int(0.25 * SR)) * env(t_(0.25), 0.001, 0.05)
    place(out, burst, 0.1, 0.35)
    for k in range(34):                                                 # shards ringing as they scatter
        f = rng.uniform(2200, 7400)
        at = 0.1 + rng.exponential(0.12)
        place(out, bell(f, 0.35, rng.uniform(0.05, 0.16), ratios=(1, 2.3), weights=(1, 0.3)), at, rng.uniform(0.08, 0.22))
    for f in (659.3, 987.8, 1318.5):                                    # a gold ring under it
        place(out, note(f, 1.3, 0.4), 0.12, 0.18)
    return finish(out)


def write(path, x):
    wav = path + '.wav'
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '96k', path + '.mp3'], check=True)
    os.remove(wav)
    print(path + '.mp3', f'{len(x) / SR:.2f} s')


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'public/sfx/skins'
    os.makedirs(out, exist_ok=True)
    write(os.path.join(out, 'gilded_kill'), kill())
    write(os.path.join(out, 'gilded_final'), final())
    write(os.path.join(out, 'gilded_head'), head())
    write(os.path.join(out, 'gilded_shatter'), shatter())
