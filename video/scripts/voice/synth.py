"""Speaks each job with Kokoro. Reads {"jobs": [{"voice", "text", "file"}]} from
stdin, writes each wav and prints one JSON line of lengths and token timings."""

import json
import os
import sys

import espeakng_loader
import numpy as np
import soundfile

# Set by the Node wrapper; kokoro reads the path as it is imported.
espeakng_loader.get_data_path = lambda: os.environ["ESPEAK_DATA_DIR"]

from kokoro import KPipeline

RATE = 24000
SILENCE = 0.005
MARGIN = int(0.05 * RATE)


def speak(pipeline, job):
    chunks, tokens, offset = [], [], 0.0
    for result in pipeline(job["text"], voice=job["voice"], speed=1):
        for token in result.tokens:
            start, end = token.start_ts, token.end_ts
            tokens.append({
                "text": token.text,
                "whitespace": token.whitespace,
                "start": None if start is None else start + offset,
                "end": None if end is None else end + offset,
            })
        chunks.append(result.audio.numpy())
        offset += len(result.audio) / RATE

    # Cut only the silence around the speech, so a beat is sized by the words.
    audio = np.concatenate(chunks)
    loud = np.flatnonzero(np.abs(audio) > SILENCE)
    first = max(0, loud[0] - MARGIN)
    last = min(len(audio), loud[-1] + MARGIN)
    audio = audio[first:last]
    seconds = len(audio) / RATE
    for token in tokens:
        for key in ("start", "end"):
            if token[key] is not None:
                token[key] = round(min(seconds, max(0.0, token[key] - first / RATE)), 3)

    soundfile.write(job["file"], audio, RATE)
    return {"seconds": round(seconds, 3), "tokens": tokens}


def main():
    pipelines = {}
    results = []
    for job in json.load(sys.stdin)["jobs"]:
        # The voice's first letter is its accent: a for American, b for British.
        accent = job["voice"][0]
        if accent not in pipelines:
            pipelines[accent] = KPipeline(lang_code=accent, repo_id="hexgrad/Kokoro-82M")
        results.append(speak(pipelines[accent], job))
    print(json.dumps(results))


if __name__ == "__main__":
    main()
