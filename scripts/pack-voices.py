"""Embed finished voice masters for the standalone game without changing their gain or timing."""
import argparse
import base64
import json
import subprocess
from pathlib import Path


# Captions are the actual words spoken by each character, split at reading breaks.
move_captions = {
    "hamel": {"s1": ["Look at the data!"], "s2": ["Show me the prompt!"], "s3": ["Evals, evals, evals!"], "super": ["The Holdout Set!"]},
    "shreya": {"s1": ["Revisions requested!"], "s2": ["Criteria drift!"], "s3": ["Release the quail!"], "super": ["Reviewer Two!"]},
    "chris": {"s1": ["Data Science Flashcards!"], "s2": ["It’s in the cookbook!"], "s3": ["Python for the win!"], "super": ["Shuffle Split!"]},
    "hugo": {"s1": ["Want to come on", "my podcast, bro?"], "s2": ["Vanishing gradient!"], "s3": ["One last question!"], "super": ["Hot Mic!"]},
    "bryan": {"s1": ["Missed one street.", "Sorry, Ravioli."], "s2": ["Make it a double!"], "s3": ["Math is art!"]},
    "charles": {"s1": ["Put it in a sandbox!"], "s2": ["Already saw it!"], "super": ["Infinite scale!"]},
}


def embed(path: Path, key: str, words: list[str] | None, delay: float) -> dict:
    info = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
        "stream=sample_rate", "-of", "default=nw=1:nk=1", str(path.resolve()),
    ], text=True)
    rate = min(48000, int(info.strip()))
    pcm = subprocess.check_output([
        "ffmpeg", "-nostdin", "-v", "error", "-i", str(path.resolve()),
        "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-c:a", "pcm_s16le",
        "-f", "s16le", "pipe:1",
    ])
    if not pcm or len(pcm) % 2:
        raise ValueError(f"Invalid PCM output for {path}")
    return {"key": key, **({"words": words} if words else {}), "delay": delay, "rate": rate,
            "frames": len(pcm) // 2, "pcm": base64.b64encode(pcm).decode("ascii")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hamel", type=Path, help="Hamel’s evals line")
    parser.add_argument("--hugo", type=Path, help="Hugo’s podcast line")
    parser.add_argument("--prompt", type=Path, help="Hamel’s Show Me the Prompt line")
    parser.add_argument("--taunts", type=Path, help="Directory of taunt masters named <fighter>.wav")
    parser.add_argument("--fighters", type=Path, help="Update any <fighter>/s1.wav, s2.wav, s3.wav, super.wav or taunt.wav masters in this directory")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not any((args.hamel, args.hugo, args.prompt, args.taunts, args.fighters)):
        parser.error("Provide at least one voice master to update")
    source = args.output if args.output.exists() else Path(__file__).resolve().parents[1] / "voice-clips.mjs"
    header = "// Prerendered dialogue. Mono signed 16-bit little-endian PCM at each clip's native rate (up to 48 kHz).\n"
    prefix = "export const voiceClips = "
    clips = json.loads(source.read_text().split(prefix, 1)[1].strip().removesuffix(";")) if source.exists() else {}
    # A kit can retire or rebind a move. Keep an existing recording if its line moves to a new slot.
    for name, clip in list(clips.items()):
        fighter = clip.get("fighter", name)
        moves = move_captions.get(fighter)
        if moves is None or clip["key"] == "taunt" or clip["key"] in moves:
            continue
        del clips[name]
        for key, words in moves.items():
            if clip.get("words") == words:
                clips[fighter + key.capitalize()] = {**clip, "key": key}
                break
    for id, path, key, words, delay in [
        ("hamel", args.hamel, "s3", ["Evals, evals, evals!"], 0.025),
        ("hugo", args.hugo, "s1", ["Want to come on", "my podcast, bro?"], 0.030),
        ("prompt", args.prompt, "s2", ["Show me the prompt!"], 0.025),
    ]:
        if path is not None:
            clips[id] = embed(path, key, words, delay)
            if id == "prompt":
                clips[id]["fighter"] = "hamel"
        elif id != "prompt" and id not in clips:
            parser.error(f"Missing --{id} master and existing clip")
    if args.taunts:
        for fighter in move_captions:
            path = args.taunts / f"{fighter}.wav"
            if not path.exists() and fighter + "Taunt" in clips:
                continue
            clips[fighter + "Taunt"] = {
                **embed(path, "taunt", None, 0.025), "fighter": fighter
            }
    if args.fighters:
        clip_names = {(clip.get("fighter", name), clip["key"]): name for name, clip in clips.items()}
        updated = 0
        for fighter, moves in move_captions.items():
            for key, words in {**moves, "taunt": None}.items():
                path = args.fighters / fighter / (key + ".wav")
                if path.exists():
                    name = clip_names.get((fighter, key), fighter + key.capitalize())
                    previous = clips.get(name, {})
                    clip = embed(path, key, words, previous.get("delay", 0.025))
                    if name != fighter:
                        clip["fighter"] = fighter
                    clips[name] = clip
                    updated += 1
        if not updated:
            parser.error("No fighter voice masters found in " + str(args.fighters))
    args.output.write_text(header + prefix + json.dumps(clips, indent=2) + ";\n")
    for id, clip in clips.items():
        print(f"{id}: {clip['rate']} Hz, {clip['frames'] / clip['rate']:.3f}s")


if __name__ == "__main__":
    main()
