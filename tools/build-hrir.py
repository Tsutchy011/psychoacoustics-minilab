#!/usr/bin/env python3
"""Make assets/hrir/sadie2-d1-48k.json: head-related impulse responses of 24 horizontal-plane directions
(every 15°) for the sound-localization experiment: its six answer directions (front, 45° and 90° left and
right, back) and the draggable reference panel (all 24), with the low-frequency interaural time
difference of each direction (the panel removes it before mixing neighbours and adds it back with a delay).

Source: SADIE II database, subject D1 (Neumann KU100 dummy head), file D1_48K_24bit_256tap_FIR_SOFA.sofa
from D1_HRIR_SOFA.zip, https://doi.org/10.5281/zenodo.12092466 (University of York, Apache License 2.0).
The SOFA file itself is not part of this repository; download it and run

    python3 -I tools/build-hrir.py path/to/D1_48K_24bit_256tap_FIR_SOFA.sofa assets/hrir/sadie2-d1-48k.json

Needs numpy, scipy and the HDF5 command-line tool h5dump (SOFA files are HDF5). Nothing in the impulse
responses is changed: the 24 rows are copied as they are (rounded to 6 significant digits).

Directions here: horizontal plane, 0 = front, +90 = right, -90 = left, 180 = back (as on the pages).
SOFA uses azimuth counter-clockwise (90 = left), so page direction d is SOFA azimuth (-d) mod 360.
Receiver 0 is the left ear (y = +0.09 m), receiver 1 the right ear.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

PAGE_DIRS = list(range(-165, 181, 15))     # -165 … 180, every 15°: 24 directions


def dump(sofa, dataset, out, start=None, count=None):
    cmd = ["h5dump", "-d", dataset]
    if start is not None:
        cmd += ["-s", start, "-c", count]
    cmd += ["-b", "LE", "-o", str(out), str(sofa)]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
    return np.fromfile(out, dtype="<f8")


def attr(sofa, name):
    out = subprocess.run(["h5dump", "-a", "/" + name, str(sofa)], check=True, capture_output=True, text=True).stdout
    first = out.split("(0):", 1)[1]
    return first.split('"', 2)[1] if '"' in first else first.strip()


def cues(L, R, fs):
    """Interaural time difference (below 1.5 kHz, µs; + = left ear later) and level difference (above 2 kHz, dB; + = right louder)."""
    n = 1 << 14
    fl, fr = np.fft.rfft(L, n), np.fft.rfft(R, n)
    f = np.fft.rfftfreq(n, 1 / fs)
    lo = f <= 1500
    cl, cr = np.fft.irfft(np.where(lo, fl, 0), n), np.fft.irfft(np.where(lo, fr, 0), n)
    xc = np.fft.irfft(np.fft.rfft(cl, 2 * n) * np.conj(np.fft.rfft(cr, 2 * n)), 2 * n)
    lag = int(np.argmax(np.concatenate([xc[-200:], xc[:201]]))) - 200   # left lags right by `lag` samples
    hi = f >= 2000
    ild = 10 * np.log10(np.sum(np.abs(fr[hi]) ** 2) / np.sum(np.abs(fl[hi]) ** 2))
    return lag / fs * 1e6, ild


def lf_itd_samples(L, R, fs):
    """Low-frequency (below 1.5 kHz) interaural time difference in samples; + = left ear later (sound from the right).
    The same method as the class version (03_デモ/build_localization_stimuli.py): 4th-order Butterworth low-pass,
    zero phase, then the peak of the cross-correlation."""
    from scipy.signal import butter, sosfiltfilt
    sos = butter(4, 1500, "low", fs=fs, output="sos")
    l, r = sosfiltfilt(sos, L), sosfiltfilt(sos, R)
    c = np.correlate(l, r, "full")
    return int(np.argmax(c)) - (len(r) - 1)


def main(sofa, out_json):
    sofa = Path(sofa)
    assert attr(sofa, "DatabaseName") == "SADIE II" and attr(sofa, "ListenerShortName") == "D1", "not the SADIE II D1 file"
    licence = attr(sofa, "License")
    assert "Apache License, Version 2.0" in licence, licence
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        pos = dump(sofa, "/SourcePosition", tmp / "pos.bin").reshape(-1, 3)
        fs = float(dump(sofa, "/Data.SamplingRate", tmp / "fs.bin")[0])
        delay = dump(sofa, "/Data.Delay", tmp / "delay.bin")
        assert np.all(delay == 0), "Data.Delay is not zero"
        n_rec, taps = 2, 256
        rows, itds, report = {}, {}, []
        for d in PAGE_DIRS:
            az = (-d) % 360
            dist = np.abs(((pos[:, 0] - az + 180) % 360) - 180) + np.abs(pos[:, 1])
            i = int(np.argmin(dist))
            assert dist[i] < 0.01, f"no measurement at azimuth {az}, elevation 0 (nearest {pos[i]})"
            ir = dump(sofa, "/Data.IR", tmp / f"ir{i}.bin", f"{i},0,0", f"1,{n_rec},{taps}").reshape(n_rec, taps)
            L, R = ir[0], ir[1]
            itd, ild = cues(L, R, fs)
            k = lf_itd_samples(L, R, fs)
            report.append(f"{d:+5d}°  SOFA az {pos[i, 0]:6.1f} el {pos[i, 1]:5.1f}  ITD {itd:+6.0f} µs ({k:+d} samples)  ILD {ild:+5.1f} dB")
            rows[str(d)] = [[float(f"{v:.6g}") for v in L], [float(f"{v:.6g}") for v in R]]
            itds[str(d)] = k
    data = {
        "source": "SADIE II database, subject D1 (Neumann KU100 dummy head): D1_48K_24bit_256tap_FIR_SOFA.sofa",
        "dataset": "https://doi.org/10.5281/zenodo.12092466",
        "reference": "Armstrong C, Thresh L, Murphy D, Kearney G (2018) A perceptual evaluation of individual and "
                     "non-individual HRTFs: a case study of the SADIE II database. Applied Sciences 8(11), 2029. "
                     "https://doi.org/10.3390/app8112029",
        "licence": "Apache-2.0 (see LICENSE-Apache-2.0.txt). " + licence.split(",")[0] + ", University of York.",
        "changes": "24 horizontal-plane directions (every 15°) copied from the SOFA file without other changes; values rounded to 6 significant digits. itd = low-frequency interaural time difference computed here.",
        "fs": fs,
        "taps": taps,
        "directions": "horizontal plane; 0 = front, +90 = right, -90 = left, 180 = back",
        "itd": itds,    # direction → samples at fs; + = left ear later (from the right). Below 1.5 kHz.
        "hrir": rows,   # direction → [left ear, right ear]
    }
    Path(out_json).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("\n".join(report))
    print(f"wrote {out_json} ({Path(out_json).stat().st_size / 1024:.0f} KB), fs {fs:g} Hz, {taps} taps")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
