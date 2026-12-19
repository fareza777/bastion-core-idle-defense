"""
Generates the complete 29-second Trailer Audio Master for Bastion Core: Idle Defense:
1) Studio-grade English Commander Voice-Over (en-US-ChristopherNeural via edge-tts)
2) Procedural Cinematic Mechanical & Sci-Fi SFX Bed (ZERO musical instruments!
   Pure non-musical turbine hum, sub-bass risers, mechanical servo impacts,
   autocannon bursts, orbital railgun roar, missile whooshes, explosions & UI locks)
3) Mixes VO + SFX cleanly with ducking & loudness normalization via ffmpeg ->
   remotion-trailer/public/audio/trailer_master.mp3 + trailer_timeline.json
"""

import asyncio
import json
import math
import os
import random
import subprocess
import wave
import numpy as np
import edge_tts

OUT_DIR = r"c:\Bastion Idle\remotion-trailer\public\audio"
TMP_DIR = r"c:\Bastion Idle\assets\raw\trailer_audio_tmp"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)

VOICE = "en-US-ChristopherNeural"
SR = 44100

SCENES = [
    {
        "id": "hook",
        "startSec": 0.25,
        "text": "One fortress. Endless mechanical waves. Can you hold the line?",
    },
    {
        "id": "evolve",
        "startSec": 4.9,
        "text": "Upgrade your cannons in real time. Evolve your Bastion into an unstoppable citadel.",
    },
    {
        "id": "boss",
        "startSec": 10.2,
        "text": "Crush colossal dreadnoughts every ten waves with Orbital Lasers and Homing Missiles.",
    },
    {
        "id": "tactics",
        "startSec": 15.8,
        "text": "Pick tactical perks, switch target priority, and trigger Core Overcharge.",
    },
    {
        "id": "offline",
        "startSec": 20.6,
        "text": "Research tech twenty-four-seven offline. Conquer five biomes in Light or Dark mode.",
    },
    {
        "id": "cta",
        "startSec": 25.5,
        "text": "Bastion Core: Idle Defense. Download free on Google Play.",
    },
]

TOTAL_SEC = 30.0


def synthesize_sfx_bed(path: str):
    """Generates pure mechanical / sci-fi cinematic SFX bed (zero musical instruments!)."""
    n_samples = int(TOTAL_SEC * SR)
    buf = np.zeros(n_samples, dtype=np.float32)
    rng = np.random.default_rng(42)

    def add_seg(t_start: float, seg: np.ndarray, gain: float = 1.0):
        idx = int(t_start * SR)
        if idx >= n_samples:
            return
        end = min(n_samples, idx + len(seg))
        buf[idx:end] += seg[: end - idx] * gain

    # Subtle filtered outpost wind / reactor air-flow bed (pure broadband noise shaped softly)
    noise = rng.standard_normal(n_samples).astype(np.float32)
    # Moving average lowpass for warm rumble
    k = np.ones(48, dtype=np.float32) / 48.0
    rumble = np.convolve(noise, k, mode="same") * 0.14
    env_bed = np.ones(n_samples, dtype=np.float32)
    env_bed[: int(0.4 * SR)] = np.linspace(0, 1, int(0.4 * SR))
    env_bed[-int(0.8 * SR) :] = np.linspace(1, 0, int(0.8 * SR))
    buf += rumble * env_bed

    def impact_boom(dur=0.65, f0=115.0, f1=26.0, noise_amt=0.35):
        n = int(dur * SR)
        t = np.linspace(0, dur, n, dtype=np.float32)
        freq = f0 * ((f1 / f0) ** (t / dur))
        phase = 2 * np.pi * np.cumsum(freq) / SR
        sub = np.sin(phase) * np.exp(-t * 5.2)
        nz = np.convolve(rng.standard_normal(n).astype(np.float32), np.ones(14) / 14.0, mode="same") * np.exp(-t * 7.5)
        return (sub * 0.85 + nz * noise_amt).astype(np.float32)

    def whoosh_riser(dur=0.55):
        n = int(dur * SR)
        t = np.linspace(0, dur, n, dtype=np.float32)
        nz = rng.standard_normal(n).astype(np.float32)
        # Band-shaping sweep via simple smoothed envelope
        env = np.maximum(0.0, np.sin(np.pi * (t / dur))) ** 1.6
        smooth = np.convolve(nz, np.ones(10) / 10.0, mode="same")
        return (smooth * env * 0.45).astype(np.float32)

    def autocannon_burst(shots=6, interval=0.11):
        dur = shots * interval + 0.12
        n = int(dur * SR)
        out = np.zeros(n, dtype=np.float32)
        for i in range(shots):
            st = int(i * interval * SR)
            sn = int(0.065 * SR)
            tt = np.linspace(0, 0.065, sn, dtype=np.float32)
            thump = np.sin(2 * np.pi * (240 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 38)
            snap = rng.standard_normal(sn).astype(np.float32) * np.exp(-tt * 55) * 0.45
            out[st : st + sn] += (thump + snap) * 0.52
        return out

    def laser_sweep(dur=1.15):
        n = int(dur * SR)
        t = np.linspace(0, dur, n, dtype=np.float32)
        freq = 360.0 + 780.0 * np.exp(-t * 2.4)
        phase = 2 * np.pi * np.cumsum(freq) / SR
        # Sawtooth-like filtered buzz (sci-fi thermal beam)
        beam = np.tanh(np.sin(phase) * 2.6) * np.maximum(0.0, np.sin(np.pi * (t / dur))) ** 0.5
        sizzle = rng.standard_normal(n).astype(np.float32) * 0.14 * np.maximum(0.0, np.sin(np.pi * (t / dur)))
        return (beam * 0.35 + sizzle).astype(np.float32)

    def servo_lock():
        n = int(0.18 * SR)
        t = np.linspace(0, 0.18, n, dtype=np.float32)
        f = 320.0 + 640.0 * (t / 0.18)
        sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 14)
        return (sig * 0.38).astype(np.float32)

    def boss_klaxon():
        n = int(0.85 * SR)
        t = np.linspace(0, 0.85, n, dtype=np.float32)
        out = np.zeros(n, dtype=np.float32)
        for p in (0.0, 0.42):
            st = int(p * SR)
            ln = int(0.32 * SR)
            tt = np.linspace(0, 0.32, ln, dtype=np.float32)
            f = 330.0 + 210.0 * (tt / 0.32)
            sig = np.tanh(np.sin(2 * np.pi * np.cumsum(f) / SR) * 2.0) * np.exp(-tt * 3.8)
            out[st : st + ln] += sig * 0.28
        return out

    # Cue choreographed mechanical SFX hits to every scene transition & visual beat!
    # Scene 1: Slam-in + rapid autocannon fire + enemy blast
    add_seg(0.05, impact_boom(0.7, 130, 28), 0.72)
    add_seg(1.4, autocannon_burst(7, 0.10), 0.50)
    add_seg(2.7, impact_boom(0.45, 100, 32), 0.55)
    add_seg(4.3, whoosh_riser(0.55), 0.65)

    # Scene 2: Evolution lock-ins (Tier 1 -> 2 -> 3)
    add_seg(4.85, impact_boom(0.55, 120, 30), 0.60)
    add_seg(5.8, servo_lock(), 0.60)
    add_seg(7.0, servo_lock(), 0.68)
    add_seg(8.2, servo_lock(), 0.75)
    add_seg(9.5, whoosh_riser(0.60), 0.70)

    # Scene 3: Mega Boss klaxon + Orbital Laser + Missile impacts
    add_seg(10.0, boss_klaxon(), 0.65)
    add_seg(11.6, laser_sweep(1.35), 0.65)
    add_seg(13.2, impact_boom(0.75, 140, 24), 0.78)
    add_seg(13.6, impact_boom(0.55, 110, 28), 0.60)
    add_seg(15.1, whoosh_riser(0.55), 0.65)

    # Scene 4: Tactical Perks + Core Overcharge burst
    add_seg(15.65, servo_lock(), 0.65)
    add_seg(17.2, autocannon_burst(8, 0.085), 0.48)
    add_seg(18.5, impact_boom(0.6, 125, 26), 0.62)
    add_seg(20.0, whoosh_riser(0.55), 0.65)

    # Scene 5: Offline Lab + Dark Mode switch
    add_seg(20.55, servo_lock(), 0.62)
    add_seg(22.6, servo_lock(), 0.65)
    add_seg(24.7, whoosh_riser(0.65), 0.72)

    # Scene 6: App Icon Hero Slam + Final CTA lock-in
    add_seg(25.35, impact_boom(0.85, 135, 24), 0.78)
    add_seg(27.8, servo_lock(), 0.60)

    # Soft clip & write 16-bit PCM WAV
    buf = np.tanh(buf * 0.92) * 0.85
    pcm = (buf * 32767.0).astype(np.int16)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


async def build_master():
    sfx_wav = os.path.join(TMP_DIR, "sfx_bed.wav")
    synthesize_sfx_bed(sfx_wav)

    # Generate every VO line via Neural TTS
    vo_files = []
    timeline = []
    for sc in SCENES:
        raw = os.path.join(TMP_DIR, f"vo_{sc['id']}.mp3")
        wav = os.path.join(TMP_DIR, f"vo_{sc['id']}.wav")
        comm = edge_tts.Communicate(sc["text"], voice=VOICE, rate="+2%", pitch="-3Hz")
        await comm.save(raw)
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", raw,
                "-af", "highpass=f=85,equalizer=f=240:t=q:w=1.2:g=2.5,equalizer=f=3200:t=q:w=1.4:g=2.2,acompressor=threshold=-16dB:ratio=3:attack=6:release=70",
                "-ar", str(SR), "-ac", "1", wav,
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        vo_files.append((sc["startSec"], wav))
        timeline.append({"id": sc["id"], "startSec": sc["startSec"], "text": sc["text"]})

    # Mix SFX bed + all delayed VO tracks with clean loudness normalization
    cmd = ["ffmpeg", "-y", "-i", sfx_wav]
    for _, wav in vo_files:
        cmd.extend(["-i", wav])

    filters = ["[0:a]volume=0.58[sfx]"]
    mix_inputs = ["[sfx]"]
    for idx, (st, _) in enumerate(vo_files, start=1):
        ms = int(round(st * 1000))
        filters.append(f"[{idx}:a]adelay={ms}|{ms},volume=1.35[v{idx}]")
        mix_inputs.append(f"[v{idx}]")

    filters.append(
        f"{''.join(mix_inputs)}amix=inputs={len(mix_inputs)}:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=8[out]"
    )

    out_mp3 = os.path.join(OUT_DIR, "trailer_master.mp3")
    cmd.extend(["-filter_complex", ";".join(filters), "-map", "[out]", "-t", str(TOTAL_SEC), "-c:a", "libmp3lame", "-b:a", "128k", out_mp3])
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    with open(os.path.join(OUT_DIR, "trailer_timeline.json"), "w", encoding="utf-8") as f:
        json.dump({"durationSec": TOTAL_SEC, "fps": 30, "scenes": timeline}, f, indent=2)

    print(f"TRAILER MASTER AUDIO GENERATED: {out_mp3} ({TOTAL_SEC}s)")


if __name__ == "__main__":
    asyncio.run(build_master())
