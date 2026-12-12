import math
import os
import struct
import wave

SR = 48000
DURATION = 40.0
N_SAMPLES = int(SR * DURATION)

# Note frequencies (Hz)
NOTE_MAP = {
    "C3": 130.81, "D3": 146.83, "E3": 164.81, "F3": 174.61, "G3": 196.00, "A3": 220.00, "Bb3": 233.08, "B3": 246.94,
    "C4": 261.63, "D4": 293.66, "E4": 329.63, "F4": 349.23, "G4": 392.00, "A4": 440.00, "Bb4": 466.16, "B4": 493.88,
    "C5": 523.25, "D5": 587.33, "E5": 659.25, "F5": 698.46, "G5": 783.99, "A5": 880.00, "Bb5": 932.33, "C6": 1046.50,
}

# Warm, gentle 3/4 Christmas waltz / "We Wish You a Merry Christmas" + lullaby cadence in F major
# Format: (beat_start, duration_beats, note_name, velocity)
BPM = 104.0
BEAT = 60.0 / BPM

MELODY = [
    # Phrase 1: We Wish You a Merry Christmas (F major)
    (0.0, 1.0, "C5", 0.55),
    (1.0, 1.0, "F5", 0.70), (2.0, 0.5, "F5", 0.55), (2.5, 0.5, "G5", 0.55), (3.0, 0.5, "F5", 0.55), (3.5, 0.5, "E5", 0.55),
    (4.0, 1.0, "D5", 0.65), (5.0, 1.0, "D5", 0.55), (6.0, 1.0, "D5", 0.55),
    (7.0, 1.0, "G5", 0.70), (8.0, 0.5, "G5", 0.55), (8.5, 0.5, "A5", 0.55), (9.0, 0.5, "G5", 0.55), (9.5, 0.5, "F5", 0.55),
    (10.0, 1.0, "E5", 0.65), (11.0, 1.0, "C5", 0.55), (12.0, 1.0, "C5", 0.55),
    (13.0, 1.0, "A5", 0.72), (14.0, 0.5, "A5", 0.55), (14.5, 0.5, "Bb5", 0.58), (15.0, 0.5, "A5", 0.55), (15.5, 0.5, "G5", 0.55),
    (16.0, 1.0, "F5", 0.68), (17.0, 1.0, "D5", 0.58), (18.0, 0.5, "C5", 0.50), (18.5, 0.5, "C5", 0.50),
    (19.0, 1.0, "D5", 0.62), (20.0, 1.0, "G5", 0.65), (21.0, 1.0, "E5", 0.60),
    (22.0, 2.5, "F5", 0.72),

    # Phrase 2: Good tidings we bring... (gentle music-box sparkle)
    (25.0, 1.0, "C5", 0.55),
    (26.0, 1.0, "F5", 0.65), (27.0, 1.0, "F5", 0.60), (28.0, 1.0, "F5", 0.60),
    (29.0, 2.0, "E5", 0.62), (31.0, 1.0, "E5", 0.55),
    (32.0, 1.0, "F5", 0.65), (33.0, 1.0, "E5", 0.60), (34.0, 1.0, "D5", 0.60),
    (35.0, 2.5, "C5", 0.65),
    (38.0, 1.0, "G5", 0.68), (39.0, 1.0, "A5", 0.70), (40.0, 1.0, "G5", 0.65), (41.0, 1.0, "F5", 0.65),
    (42.0, 1.0, "C6", 0.72), (43.0, 1.0, "C5", 0.52), (44.0, 0.5, "C5", 0.48), (44.5, 0.5, "C5", 0.48),
    (45.0, 1.0, "D5", 0.60), (46.0, 1.0, "G5", 0.65), (47.0, 1.0, "E5", 0.60),
    (48.0, 3.0, "F5", 0.75),

    # Phrase 3: Magical starry lullaby outro (high celesta arpeggio)
    (52.0, 1.5, "C5", 0.48), (53.5, 1.5, "F5", 0.52), (55.0, 1.5, "A5", 0.56),
    (56.5, 2.0, "C6", 0.62), (58.5, 1.5, "A5", 0.52), (60.0, 2.0, "G5", 0.55),
    (62.0, 1.5, "F5", 0.52), (63.5, 1.5, "A5", 0.55), (65.0, 4.0, "C6", 0.58),
]

# Warm string pad chords: (beat_start, duration_beats, [notes])
CHORDS = [
    (0.0, 4.0, ["F3", "A3", "C4"]),
    (4.0, 3.0, ["Bb3", "D4", "F4"]),
    (7.0, 3.0, ["G3", "C4", "E4"]),
    (10.0, 3.0, ["C3", "G3", "C4", "E4"]),
    (13.0, 3.0, ["F3", "A3", "C4", "F4"]),
    (16.0, 3.0, ["Bb3", "D4", "F4"]),
    (19.0, 3.0, ["G3", "C4", "E4"]),
    (22.0, 4.0, ["F3", "A3", "C4", "F4"]),
    (26.0, 3.0, ["F3", "A3", "C4"]),
    (29.0, 3.0, ["C3", "G3", "C4", "E4"]),
    (32.0, 3.0, ["D3", "A3", "D4", "F4"]),
    (35.0, 3.0, ["C3", "G3", "C4", "E4"]),
    (38.0, 4.0, ["G3", "Bb3", "D4", "F4"]),
    (42.0, 3.0, ["F3", "A3", "C4", "F4"]),
    (45.0, 3.0, ["G3", "C4", "E4"]),
    (48.0, 4.0, ["F3", "A3", "C4", "F4"]),
    (52.0, 6.0, ["F3", "A3", "C4", "G4"]),
    (58.0, 6.0, ["Bb3", "D4", "F4", "A4"]),
    (64.0, 6.0, ["F3", "A3", "C4", "F4"]),
]


def main():
    left = [0.0] * N_SAMPLES
    right = [0.0] * N_SAMPLES

    # 1. Warm orchestral string pad
    for b_start, b_dur, notes in CHORDS:
        t0 = b_start * BEAT
        dur = b_dur * BEAT
        i0 = max(0, int(t0 * SR))
        i1 = min(N_SAMPLES, int((t0 + dur + 0.6) * SR))
        att = 0.45
        rel = 0.60
        for idx, n in enumerate(notes):
            f = NOTE_MAP[n]
            pan = 0.38 + 0.24 * (idx / max(1, len(notes) - 1))
            gl = math.cos(pan * math.pi / 2.0)
            gr = math.sin(pan * math.pi / 2.0)
            amp = 0.055 / math.sqrt(len(notes))
            two_pi_f = 2.0 * math.pi * f
            for i in range(i0, i1):
                dt = (i - i0) / SR
                if dt < att:
                    env = dt / att
                elif dt > dur:
                    env = max(0.0, 1.0 - (dt - dur) / rel)
                else:
                    env = 1.0
                # Soft warm sine + gentle octave + subtle vibrato
                vib = 1.0 + 0.0018 * math.sin(2.0 * math.pi * 4.5 * dt)
                s = (
                    0.78 * math.sin(two_pi_f * vib * dt)
                    + 0.16 * math.sin(2.0 * two_pi_f * dt)
                    + 0.06 * math.sin(0.5 * two_pi_f * dt)
                ) * env * amp
                left[i] += s * gl
                right[i] += s * gr

    # 2. Celesta / music-box melody
    for idx, (b_start, b_dur, note, vel) in enumerate(MELODY):
        t0 = b_start * BEAT
        ring = max(1.6, b_dur * BEAT + 1.0)
        i0 = max(0, int(t0 * SR))
        i1 = min(N_SAMPLES, int((t0 + ring) * SR))
        f = NOTE_MAP[note]
        two_pi_f = 2.0 * math.pi * f
        pan = 0.44 + 0.12 * math.sin(idx * 0.7)
        gl = math.cos(pan * math.pi / 2.0)
        gr = math.sin(pan * math.pi / 2.0)
        amp = 0.16 * vel
        for i in range(i0, i1):
            dt = (i - i0) / SR
            att = min(1.0, dt / 0.008)
            env = att * math.exp(-dt * 2.1)
            # Celesta timbre: pure fundamental + soft bell overtones
            s = (
                0.76 * math.sin(two_pi_f * dt)
                + 0.18 * math.sin(2.0 * two_pi_f * dt) * math.exp(-dt * 3.5)
                + 0.06 * math.sin(3.98 * two_pi_f * dt) * math.exp(-dt * 8.0)
            ) * env * amp
            left[i] += s * gl
            right[i] += s * gr

    # 3. Simple warm stereo delay/reverb tail
    d1 = int(0.145 * SR)
    d2 = int(0.235 * SR)
    for i in range(d2, N_SAMPLES):
        left[i] += 0.24 * right[i - d1] + 0.14 * left[i - d2]
        right[i] += 0.24 * left[i - d1] + 0.14 * right[i - d2]

    # Normalize gently to -6 dBFS peak
    peak = max(max(abs(x) for x in left), max(abs(x) for x in right), 1e-6)
    scale = 0.48 / peak

    out_path = r"c:\sites\qualixar\santa\media\bgm_christmas.wav"
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with wave.open(out_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        frames = bytearray()
        for l_val, r_val in zip(left, right):
            li = max(-32767, min(32767, int(l_val * scale * 32767)))
            ri = max(-32767, min(32767, int(r_val * scale * 32767)))
            frames.extend(struct.pack("<hh", li, ri))
        wf.writeframes(bytes(frames))
    print(f"Saved BGM: {out_path} ({DURATION}s, 48kHz stereo)")


if __name__ == "__main__":
    main()
