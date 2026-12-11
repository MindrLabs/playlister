import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

from ffmpeg_errors import ffmpeg_failure

MEASURED_KEYS = {
    "measured_I": "input_i",
    "measured_TP": "input_tp",
    "measured_LRA": "input_lra",
    "measured_thresh": "input_thresh",
    "offset": "target_offset",
}


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--level", type=float, default=-14.0)
    parser.add_argument("--true-peak", type=float, default=-1.0)
    parser.add_argument("--loudness-range", type=float, default=11.0)
    parser.add_argument("--sample-rate", type=int, default=48000)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    return parser.parse_args()


def loudnorm_filter(arguments, measurement=None):
    options = [
        f"I={arguments.level}",
        f"TP={arguments.true_peak}",
        f"LRA={arguments.loudness_range}",
    ]

    if measurement is None:
        options.append("print_format=json")
    else:
        options.extend(
            f"{option}={measurement[key]}"
            for option, key in MEASURED_KEYS.items()
        )
        options.append("linear=true")

    return "loudnorm=" + ":".join(options)


def capture_ffmpeg_stderr(arguments, ffmpeg_arguments):
    completed = subprocess.run(
        [
            arguments.ffmpeg,
            "-hide_banner",
            "-nostats",
            "-nostdin",
            *ffmpeg_arguments,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    message = completed.stderr.decode("utf-8", errors="replace")

    if completed.returncode != 0:
        raise ffmpeg_failure(completed.returncode, message)

    return message


def measure(arguments):
    message = capture_ffmpeg_stderr(
        arguments,
        [
            "-i",
            arguments.input,
            "-vn",
            "-af",
            loudnorm_filter(arguments),
            "-f",
            "null",
            "-",
        ],
    )
    start = message.rfind("{")
    end = message.rfind("}") + 1

    if start < 0 or end <= start:
        raise RuntimeError("ffmpeg printed no loudnorm measurement")

    return json.loads(message[start:end])


def normalize(arguments, measurement):
    filters = []

    if math.isfinite(float(measurement["input_i"])):
        filters = ["-af", loudnorm_filter(arguments, measurement)]

    capture_ffmpeg_stderr(
        arguments,
        [
            "-y",
            "-i",
            arguments.input,
            "-vn",
            *filters,
            "-ar",
            str(arguments.sample_rate),
            "-c:a",
            "pcm_s16le",
            arguments.output,
        ],
    )


def main():
    arguments = parse_arguments()
    output = Path(arguments.output)
    output.parent.mkdir(parents=True, exist_ok=True)

    try:
        normalize(arguments, measure(arguments))
    except BaseException:
        output.unlink(missing_ok=True)
        raise

    sys.stdout.buffer.write(f"{output.resolve()}\n".encode())
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
