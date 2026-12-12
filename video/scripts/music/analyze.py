"""Measures each downloaded track for the table in src/timeline/pieces/music.js.

Usage: python analyze.py <music folder> <out folder>
Needs librosa, scipy, soundfile and matplotlib, in a throwaway venv.

librosa can lock onto the off-beat and its beats can drift, so it only gives a
rough tempo: the period and phase come from the kicks (below 120 Hz), as the one
constant grid that fits them. Each plot shows 4 bars to check by eye.
"""
import json
import pathlib
import sys

import librosa
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, find_peaks, sosfiltfilt

SR = 48000
# Where reading the plot overrules the score: track 130's quiet kicks are under
# loud off-beat bass, and the steepest-rise grid sits about 40 ms after them.
BY_EYE = {"130": "climbs from silence"}
HOP = 240  # 5 ms
source, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

for path in sorted(source.glob("*.mp3")):
    y, _ = librosa.load(path, sr=SR, mono=True)
    _, beats = librosa.beat.beat_track(y=y, sr=SR, units="time")
    rough = np.median(np.diff(beats))
    low = np.abs(sosfiltfilt(butter(4, 120, "low", fs=SR, output="sos"), y))
    env = low[: len(low) // HOP * HOP].reshape(-1, HOP).max(1)
    t = np.arange(len(env)) * HOP / SR
    # Two readings of where a kick is, and neither is right for every track: the
    # steepest rises (loud kicks), or the climbs out of near silence (quiet kicks
    # under loud off-beat bass). Fit a constant grid to each and keep the one
    # whose lines have the most rise on them.
    rise = np.maximum(np.diff(env, prepend=env[0]), 0)
    peaks, props = find_peaks(rise, height=rise.max() * 0.25, distance=int(rough * 0.4 * SR / HOP))
    quiet = env < 0.1 * np.percentile(env, 99)
    starts = [i for i in range(10, len(env) - 10) if not quiet[i] and quiet[i - 10:i].all()]
    near = maximum_filter1d(np.minimum(rise, 0.3 * np.percentile(rise, 99.5)), 7)  # 15 ms either side
    periods = np.arange(rough * 0.96, rough * 1.04, 0.00001)
    fits = {}
    for name, kicks, weight in (
        ("steepest rises", t[peaks], props["peak_heights"]),
        ("climbs from silence", t[starts], np.ones(len(starts))),
    ):
        agree = np.array([np.sum(weight * np.exp(2j * np.pi * kicks / p)) for p in periods]) / np.sum(weight)
        best = int(np.argmax(np.abs(agree)))
        p = periods[best]
        first = (np.angle(agree[best]) / (2 * np.pi) * p) % p
        lines = np.arange(first, t[-1], p)
        fits[name] = (float(near[(lines * SR / HOP).astype(int)].mean() / near.mean()), p, first)
    name = BY_EYE.get(path.stem) or max(fits, key=lambda k: fits[k][0])
    strength, period, checked = fits[name]
    print(path.stem, {k: (round(v[0], 2), round(float(v[1]), 5), round(float(v[2]), 3)) for k, v in fits.items()})
    # How far librosa's own beats sit from that grid.
    offs = np.angle(np.exp(2j * np.pi * (beats - checked) / period)) / (2 * np.pi) * period
    offset = float(np.median(offs))
    # The intro is over once a whole second is as loud as half the track's usual.
    second = y[: len(y) // SR * SR].reshape(-1, SR)
    loud = np.sqrt((second**2).mean(1))
    begin = int(np.argmax(loud >= 0.7 * np.median(loud)))
    # 50 ms windows while playing, the same measure as the voice and effects.
    seg = y[begin * SR : (begin + 40) * SR]
    win = SR // 20
    rms = np.sqrt((seg[: len(seg) // win * win].reshape(-1, win) ** 2).mean(1))
    rms_db = 20 * np.log10(np.median(rms[rms > 1e-4]))

    print(path.stem, json.dumps({
        "rmsDb": round(float(rms_db), 1),
        "beatSeconds": round(float(period), 5),
        "firstBeat": round(float(checked), 3),
        "fromSeconds": begin,
    }), f"| {60 / period:.2f} BPM, grid from the {name}, rises on its lines {strength:.1f}x the average, librosa's beats sit {offset * 1000:+.0f} ms "
        f"(median) from this grid, length {len(y) / SR:.1f} s")

    fig, ax = plt.subplots(figsize=(14, 3))
    view = (t >= begin) & (t < begin + 16 * period)
    ax.plot(t[view], env[view], lw=0.8)
    for k in range(int((begin - checked) / period), int((begin - checked) / period) + 18):
        x = checked + k * period
        if begin <= x < begin + 16 * period:
            ax.axvline(x, color="r", lw=1)
    ax.set_title(f"{path.stem}: below 120 Hz against the checked beat lines, 4 bars from {begin} s")
    fig.tight_layout()
    fig.savefig(out / f"beatgrid-{path.stem}.png", dpi=90)
    plt.close(fig)
