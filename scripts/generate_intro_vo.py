"""
Generates studio-grade English Commander Voice-Over (VO) for the Bastion Core Cinematic Intro
using Microsoft Neural TTS (edge-tts, en-US-ChristopherNeural) + ffmpeg comms polish & normalization.
Also outputs exact per-scene audio cue durations into public/assets/audio/intro_vo_meta.json.
"""

import asyncio
import json
import os
import subprocess
import edge_tts

OUT_DIR = r"c:\Bastion Idle\public\assets\audio"
TMP_DIR = r"c:\Bastion Idle\assets\raw\vo_tmp"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TMP_DIR, exist_ok=True)

VOICE = "en-US-ChristopherNeural"
RATE = "-4%"
PITCH = "-4Hz"

SCENES = [
    {
        "id": "scene1",
        "tag": "SECTOR 07 // PERIMETER ALERT",
        "text": "Command alert. Rogue mechanized divisions have breached the outer ridge. Sector Seven is under siege.",
        "pauseAfter": 0.45,
    },
    {
        "id": "scene2",
        "tag": "BASTION CORE // SYSTEMS ONLINE",
        "text": "Activating Bastion Core. Automated twin cannons online. Energy shield dome stabilized. Defense drones standing by.",
        "pauseAfter": 0.45,
    },
    {
        "id": "scene3",
        "tag": "DEFENSE PROTOCOL // HOLD THE LINE",
        "text": "Colossal dreadnoughts strike every ten waves. Upgrade your arsenal, evolve your fortress, and hold the line, Commander.",
        "pauseAfter": 0.60,
    },
]


def probe_duration(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
    return float(out)


async def synth_scenes():
    wav_parts = []
    timeline = []
    cursor = 0.25  # brief 0.25s lead-in

    # Create lead-in silence
    lead_wav = os.path.join(TMP_DIR, "lead.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.25", lead_wav],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    wav_parts.append(lead_wav)

    for idx, sc in enumerate(SCENES):
        raw_mp3 = os.path.join(TMP_DIR, f"{sc['id']}_raw.mp3")
        clean_wav = os.path.join(TMP_DIR, f"{sc['id']}.wav")
        sil_wav = os.path.join(TMP_DIR, f"{sc['id']}_sil.wav")

        comm = edge_tts.Communicate(sc["text"], voice=VOICE, rate=RATE, pitch=PITCH)
        await comm.save(raw_mp3)

        # Clean cinematic commander polish: highpass 85Hz, subtle warm presence boost, gentle compression
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                raw_mp3,
                "-af",
                "highpass=f=85,equalizer=f=240:t=q:w=1.2:g=2.5,equalizer=f=3200:t=q:w=1.4:g=2.0,acompressor=threshold=-16dB:ratio=3:attack=8:release=80,loudnorm=I=-15:TP=-1.5:LRA=7",
                "-ar",
                "44100",
                "-ac",
                "1",
                clean_wav,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        dur = probe_duration(clean_wav)

        subprocess.run(
            ["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", str(sc["pauseAfter"]), sil_wav],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        timeline.append(
            {
                "id": sc["id"],
                "tag": sc["tag"],
                "text": sc["text"],
                "startSec": round(cursor, 3),
                "endSec": round(cursor + dur + sc["pauseAfter"], 3),
            }
        )
        cursor += dur + sc["pauseAfter"]
        wav_parts.append(clean_wav)
        wav_parts.append(sil_wav)

    # Concatenate into crisp compressed MP3 (lightweight for mobile APK!)
    concat_txt = os.path.join(TMP_DIR, "concat.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for p in wav_parts:
            safe = p.replace("\\", "/")
            f.write(f"file '{safe}'\n")

    final_mp3 = os.path.join(OUT_DIR, "intro_vo.mp3")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            concat_txt,
            "-c:a",
            "libmp3lame",
            "-b:a",
            "96k",
            final_mp3,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    total_dur = probe_duration(final_mp3)
    meta = {"totalDurationSec": round(total_dur, 3), "voice": VOICE, "scenes": timeline}
    with open(os.path.join(OUT_DIR, "intro_vo_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    print(f"GENERATED CINEMATIC ENGLISH VO: {final_mp3} ({total_dur:.2f}s)")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    asyncio.run(synth_scenes())
