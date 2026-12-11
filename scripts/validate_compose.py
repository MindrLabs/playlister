import argparse
import asyncio
import copy
import hashlib
import io
import json
import math
import os
import subprocess
import sys
import threading
from pathlib import Path
from time import perf_counter, sleep

import compose_track
import ffmpeg_errors
import numpy
import psutil
import yaml
from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
STYLE_BAND_COUNTS_PATH = (
    ROOT / "templates" / "src" / "shared" / "style-band-counts.json"
)
STYLES = list(json.loads(STYLE_BAND_COUNTS_PATH.read_text(encoding="utf-8")))
RESOLUTIONS = ["1280x720", "1920x1080"]
STAGES = [
    "prepare",
    "tone",
    "cells",
    "workers",
    "concurrency",
    "silent",
    "report",
]

SIGNAL_EXPRESSION = (
    "0.30*sin(2*PI*55*t)*pow(abs(sin(PI*2*t)),3)+"
    "0.16*sin(2*PI*(196+98*floor(mod(t/4,4)))*t)*(0.55+0.45*sin(2*PI*t/23))+"
    "0.12*sin(2*PI*(660+220*floor(mod(t*2,5)))*t)*pow(abs(sin(PI*4*t)),2)"
    "*(0.5+0.5*sin(2*PI*t/37))+"
    "0.08*sin(2*PI*(2400+1600*sin(2*PI*t/29))*t)*(0.5+0.5*sin(2*PI*t/11))+"
    "0.07*(2*random(0)-1)*pow(abs(sin(PI*4*t+0.8)),24)"
)

REWIRES = {
    "${jobs.process-cover.output.file_url}": "${input.cover}",
    "${jobs.extract-spectrum.output.": "${input.spectrum.",
    "${jobs.fanout-audio.output.for-encode}": "${input.audio as audio;path}",
    "${jobs.compose-frames.output}": "${input.clip}",
}


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-folder", default="output/validate")
    parser.add_argument("--duration", type=float, default=120.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--samples", type=int, default=12)
    parser.add_argument("--styles", default=",".join(STYLES))
    parser.add_argument("--resolutions", default=",".join(RESOLUTIONS))
    parser.add_argument("--portrait-styles", default="orbital")
    parser.add_argument("--portrait-resolutions", default="1080x1920")
    parser.add_argument("--concurrency-styles", default="orbital,orbital")
    parser.add_argument("--concurrency-resolution", default="1280x720")
    parser.add_argument("--stages", default=",".join(STAGES))
    parser.add_argument("--fresh", action="store_true")
    parser.add_argument("--revision", default="1")
    parser.add_argument("--silent-styles", default="orbital")
    parser.add_argument("--silent-resolutions", default="1920x1080")
    parser.add_argument("--silent-duration", type=float, default=30.0)
    parser.add_argument("--min-free-gb", type=float, default=2.0)
    parser.add_argument("--memory-wait", type=float, default=600.0)
    parser.add_argument("--worker-style", default="orbital")
    parser.add_argument("--worker-resolution", default="1920x1080")
    parser.add_argument("--worker-grid", default="3x8,2x4,2x2")
    parser.add_argument("--worker-repeats", type=int, default=2)
    return parser.parse_args()


def parse_resolution(text):
    width, height = text.lower().split("x")
    return int(width), int(height)


def mean_squared_error(first, second):
    difference = first.astype(numpy.float64) - second.astype(numpy.float64)
    return float(numpy.mean(difference * difference))


def psnr_from_error(error):
    return math.inf if error == 0 else 10 * math.log10(255**2 / error)


def pooled_psnr(errors):
    return psnr_from_error(sum(errors) / len(errors))


def sample_indices(frame_count, samples):
    return [
        int((index + 0.5) * frame_count / samples) for index in range(samples)
    ]


def wait_for_memory(minimum, timeout, available, sleep, interval=10.0):
    waited = 0.0

    while available() < minimum:
        if waited >= timeout:
            return False

        sleep(interval)
        waited += interval

    return True


def free_memory():
    return psutil.virtual_memory().available


async def ensure_memory(arguments, label):
    minimum = arguments.min_free_gb * 2**30
    print(
        f"free memory before {label}: {free_memory() / 2**30:.1f} GB",
        file=sys.stderr,
        flush=True,
    )

    if not await asyncio.to_thread(
        wait_for_memory, minimum, arguments.memory_wait, free_memory, sleep
    ):
        raise SystemExit(
            f"Stopped before {label}: free memory stayed below"
            f" {arguments.min_free_gb} GB for {arguments.memory_wait:.0f} s"
        )


def run_ffmpeg(arguments):
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *arguments],
        check=True,
    )


def generate_signal(path, duration):
    run_ffmpeg(
        [
            "-f",
            "lavfi",
            "-i",
            f"aevalsrc='{SIGNAL_EXPRESSION}':s=44100:d={duration}",
            "-c:a",
            "flac",
            str(path),
        ]
    )


def generate_tone(path):
    run_ffmpeg(
        [
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=44100:duration=10",
            "-c:a",
            "flac",
            str(path),
        ]
    )


def generate_cover(path):
    size = 1024
    rows, columns = numpy.mgrid[0:size, 0:size] / (size - 1)
    red = 40 + 180 * columns
    green = 60 + 90 * rows + 40 * numpy.sin(columns * 9)
    blue = 150 - 100 * rows + 60 * numpy.cos(rows * 7)
    distance = numpy.hypot(columns - 0.62, rows - 0.4)
    rings = (numpy.sin(distance * 60) > 0.6) & (distance < 0.35)
    pixels = numpy.stack([red, green, blue], axis=-1)
    pixels[rings] = [245, 230, 200]
    Image.fromarray(numpy.clip(pixels, 0, 255).astype(numpy.uint8)).save(path)


def probe(path):
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-count_frames",
            "-show_entries",
            (
                "stream=codec_type,codec_name,sample_rate,duration,"
                "duration_ts,time_base,start_time,nb_frames,nb_read_frames"
                ":format=duration"
            ),
            "-of",
            "json",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    data = json.loads(result.stdout)
    summary = {"format_duration": float(data["format"]["duration"])}

    for stream in data["streams"]:
        kind = stream["codec_type"]
        summary[kind] = {
            "codec": stream.get("codec_name"),
            "duration": float(stream["duration"])
            if "duration" in stream
            else None,
            "start_time": float(stream["start_time"])
            if "start_time" in stream
            else None,
            "frames": int(stream["nb_read_frames"])
            if "nb_read_frames" in stream
            else None,
            "sample_rate": int(stream["sample_rate"])
            if "sample_rate" in stream
            else None,
        }

    return summary


def decode_frames(path, indices, width, height):
    selection = "+".join(f"eq(n,{index})" for index in indices)
    matrix = compose_track.color_matrix_for(height)
    filters = ",".join(
        [
            f"select='{selection}'",
            f"scale=in_color_matrix={matrix}:in_range=tv"
            ":flags=bicubic+accurate_rnd+full_chroma_int",
            "format=rgb24",
        ]
    )
    result = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-an",
            "-vf",
            filters,
            "-fps_mode",
            "passthrough",
            "-f",
            "rawvideo",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    frames = numpy.frombuffer(result.stdout, dtype=numpy.uint8).reshape(
        -1, height, width, 3
    )

    if len(frames) != len(indices):
        raise RuntimeError(
            f"Decoded {len(frames)} of {len(indices)} sampled frames"
            f" from {path}"
        )

    return frames


def decoded_samples(path):
    result = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-ac",
            "1",
            "-ar",
            "44100",
            "-f",
            "s16le",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    return len(result.stdout) // 2


def encode_truth(truth, folder, quality, fps):
    height, width = truth.shape[1:3]
    path = folder / f"truth-crf{quality}.mp4"
    encoder = compose_track.open_encoder(
        argparse.Namespace(
            ffmpeg="ffmpeg",
            width=width,
            height=height,
            fps=fps,
            quality=quality,
            output=str(path),
        )
    )
    alpha = numpy.full((height, width, 1), 255, dtype=numpy.uint8)

    for frame in truth:
        encoder.stdin.write(
            numpy.concatenate([frame, alpha], axis=-1).tobytes()
        )

    code, message = compose_track.finish_encoder(encoder)

    if code != 0:
        raise ffmpeg_errors.ffmpeg_failure(code, message)

    return decode_frames(path, list(range(len(truth))), width, height)


def build_configuration(store_folder, env):
    from mindor.dsl.loader import ComposeConfigLoader

    configuration = yaml.safe_load(
        ComposeConfigLoader("model-compose")._resolve_environment_variables(
            (ROOT / "model-compose.yml").read_text(encoding="utf-8"), env
        )
    )
    track = next(
        workflow
        for workflow in configuration["workflows"]
        if workflow["id"] == "render-track"
    )
    jobs = {job["id"]: job for job in track["jobs"]}

    def reuse(job_id, depends_on=None):
        text = json.dumps(jobs[job_id])

        for source, target in REWIRES.items():
            text = text.replace(source, target)

        job = json.loads(text)
        job.pop("depends_on", None)

        if depends_on:
            job["depends_on"] = depends_on

        return job

    def store(job_id, source, depends_on):
        return {
            "id": job_id,
            "component": "validate-store",
            "input": {"source": source, "path": "${input.name}"},
            "depends_on": [depends_on],
        }

    configuration["components"].append(
        {
            "id": "validate-store",
            "type": "file-store",
            "driver": "local",
            "base_path": store_folder.as_posix(),
            "action": {
                "method": "put",
                "path": "${input.path}",
                "source": "${input.source}",
            },
        }
    )
    configuration["workflows"].extend(
        [
            {
                "id": "validate-prepare",
                "jobs": [
                    copy.deepcopy(jobs[job_id])
                    for job_id in [
                        "normalize-audio",
                        "encode-audio",
                        "fanout-audio",
                        "extract-spectrum",
                        "check-cover",
                        "process-cover",
                        "skip-cover",
                    ]
                ]
                + [
                    store(
                        "store-audio",
                        "${jobs.fanout-audio.output.for-encode}",
                        "fanout-audio",
                    ),
                    reuse("delete-audio", ["store-audio"]),
                ],
                "output": {
                    "audio": "${jobs.store-audio.output.path}",
                    "spectrum": "${jobs.extract-spectrum.output}",
                    "cover": "${jobs.process-cover.output.file_url}",
                },
            },
            {
                "id": "validate-compose",
                "jobs": [reuse("compose-frames")],
                "output": {"clip": "${jobs.compose-frames.output}"},
            },
            {
                "id": "validate-mux",
                "jobs": [
                    reuse("encode"),
                    store("store-video", "${jobs.encode.output}", "encode"),
                ],
                "output": {"path": "${jobs.store-video.output.path}"},
            },
        ]
    )
    return configuration


def open_manager(output_folder):
    from mindor.core.compose.manager import ComposeManager
    from mindor.core.utils.env import load_env_files
    from mindor.dsl.loader import load_compose_config

    path = output_folder / "validate-compose.yml"
    env = load_env_files(".", [])
    configuration = build_configuration(output_folder / "runs", env)
    path.write_text(
        yaml.safe_dump(
            configuration, sort_keys=False, allow_unicode=True, width=1000
        ),
        encoding="utf-8",
    )
    return ComposeManager(load_compose_config(".", [path], env), daemon=False)


async def run_workflow(manager, workflow_id, values):
    if not manager.controller.started:
        await manager.controller.start()

    state = await manager.controller.run_workflow(workflow_id, values)

    if state.error:
        raise RuntimeError(f"{workflow_id} failed: {state.error}")

    return state.output


def resident_size(process):
    try:
        return process.memory_info().rss
    except psutil.Error:
        return 0


class TreeMemory:
    def __init__(self, interval=0.2):
        self.interval = interval
        self.total = 0
        self.children = 0
        self.composers = {}
        self.stopped = threading.Event()
        self.thread = threading.Thread(target=self.watch, daemon=True)

    def watch(self):
        root = psutil.Process()

        while not self.stopped.wait(self.interval):
            with_children = 0

            for child in root.children(recursive=False):
                tree = [child]

                try:
                    tree += child.children(recursive=True)
                    command = child.cmdline()
                except psutil.Error:
                    continue

                size = sum(resident_size(process) for process in tree)
                with_children += size

                if (
                    any(part.endswith("compose_track.py") for part in command)
                    and "--html" in command
                ):
                    key = Path(command[command.index("--html") + 1]).stem
                    self.composers[key] = max(self.composers.get(key, 0), size)

            self.children = max(self.children, with_children)
            self.total = max(self.total, with_children + resident_size(root))

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exception):
        self.stopped.set()
        self.thread.join()


def megabytes(size):
    return round(size / 2**20)


def track_values(prepared, style, width, height, fps, name):
    return {
        "title": "Validation Signal",
        "artist": "Generator",
        "track_index": 0,
        "colors": None,
        "fps": fps,
        "style": style,
        "width": width,
        "height": height,
        "cover": prepared["cover"],
        "spectrum": prepared["spectrum"],
        "audio": prepared["audio"],
        "name": name,
    }


def page_properties(values):
    spectrum = values["spectrum"]

    return {
        "title": values["title"],
        "artist": values["artist"],
        "trackIndex": values["track_index"],
        "cover": values["cover"],
        "colors": values["colors"],
        "spectrum": {
            "frames": spectrum["frames"],
            "frameRate": spectrum["frame_rate"],
            "bandCount": spectrum["band_count"],
            "duration": spectrum["duration"],
        },
        "width": values["width"],
        "height": values["height"],
    }


def compose_command(arguments, style, size, duration, output, extra=()):
    width, height = size
    return [
        sys.executable,
        "-B",
        str(ROOT / "scripts" / "compose_track.py"),
        "--html",
        str(ROOT / "templates" / "dist" / f"{style}.html"),
        "--fps",
        str(arguments.fps),
        "--duration",
        str(duration),
        "--width",
        str(width),
        "--height",
        str(height),
        "--output",
        str(output),
        *extra,
    ]


async def run_compose_script(command, values):
    result = await asyncio.to_thread(
        subprocess.run,
        command,
        input=json.dumps(page_properties(values)).encode("utf-8"),
        capture_output=True,
        check=True,
    )
    return result.stderr.decode("utf-8", "replace").strip().splitlines()[-1:]


async def prepare_track(
    manager, output_folder, audio_path, cover_path, fps, name
):
    output = await run_workflow(
        manager,
        "validate-prepare",
        {
            "audio_path": str(audio_path),
            "cover_image": str(cover_path) if cover_path else None,
            "fps": fps,
            "name": name,
        },
    )
    return {
        "audio": str((output_folder / "runs" / output["audio"]).resolve()),
        "spectrum": output["spectrum"],
        "cover": output["cover"],
    }


async def run_compose(manager, output_folder, values, probe_clip=True):
    compose_started = perf_counter()
    clip = (await run_workflow(manager, "validate-compose", values))["clip"]
    compose_finished = perf_counter()
    clip_probe = await asyncio.to_thread(probe, clip) if probe_clip else None
    mux_started = perf_counter()
    path = (
        await run_workflow(manager, "validate-mux", {**values, "clip": clip})
    )["path"]
    mux_finished = perf_counter()
    compose_seconds = compose_finished - compose_started
    mux_seconds = mux_finished - mux_started
    return {
        "path": str(output_folder / "runs" / path),
        "clip": clip_probe,
        "compose_seconds": compose_seconds,
        "mux_seconds": mux_seconds,
        "seconds": compose_seconds + mux_seconds,
    }


async def capture_truth(style, values, duration, times):
    html = ROOT / "templates" / "dist" / f"{style}.html"

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)

        try:
            page = await compose_track.open_page(
                browser,
                argparse.Namespace(
                    html=str(html),
                    width=values["width"],
                    height=values["height"],
                    duration=duration,
                ),
                page_properties(values),
            )
            layout = await page.evaluate(compose_track.READ_LAYOUT_SCRIPT)
            frames = []

            for time in times:
                await page.evaluate("(time) => window.render(time)", time)
                image = Image.open(
                    io.BytesIO(await page.screenshot(type="png"))
                ).convert("RGB")
                frames.append(numpy.asarray(image))
        finally:
            await browser.close()

    return layout, numpy.stack(frames)


def score(frames, truth, region):
    canvas = compose_track.region_slice(region)
    full_errors = [
        mean_squared_error(frame, truth_frame)
        for frame, truth_frame in zip(frames, truth, strict=True)
    ]
    canvas_errors = [
        mean_squared_error(frame[canvas], truth_frame[canvas])
        for frame, truth_frame in zip(frames, truth, strict=True)
    ]
    return {
        "full": pooled_psnr(full_errors),
        "canvas": pooled_psnr(canvas_errors),
        "full_min": min(psnr_from_error(error) for error in full_errors),
        "canvas_min": min(psnr_from_error(error) for error in canvas_errors),
    }


async def measure_cell(
    manager, output_folder, prepared, style, resolution, arguments
):
    width, height = parse_resolution(resolution)
    name = f"{style}-{resolution}"
    folder = output_folder / "cells" / name
    folder.mkdir(parents=True, exist_ok=True)
    duration = prepared["spectrum"]["duration"]
    expected = compose_track.count_frames(duration, arguments.fps)

    with TreeMemory() as memory:
        composed = await run_compose(
            manager,
            output_folder,
            track_values(
                prepared,
                style,
                width,
                height,
                arguments.fps,
                f"{name}-compose.mp4",
            ),
        )

    composed["peak_children_mb"] = megabytes(memory.children)
    composed["peak_total_mb"] = megabytes(memory.total)
    composed["probe"] = probe(composed["path"])

    indices = sample_indices(expected, arguments.samples)
    values = track_values(prepared, style, width, height, arguments.fps, name)
    layout, truth = await capture_truth(
        style, values, duration, [index / arguments.fps for index in indices]
    )
    region = compose_track.pixel_region(layout["canvas"], width, height)
    compose_frames = decode_frames(composed["path"], indices, width, height)
    middle = len(indices) // 2
    side_by_side = folder / f"side-by-side-frame-{indices[middle]}.png"
    Image.fromarray(
        numpy.hstack([compose_frames[middle], truth[middle]])
    ).save(side_by_side)
    Image.fromarray(truth[middle]).save(
        folder / f"truth-frame-{indices[middle]}.png"
    )
    composed["fidelity"] = score(compose_frames, truth, region)
    ceiling = {
        "crf17": score(
            encode_truth(truth, folder, 17, arguments.fps), truth, region
        ),
        "yuv420p": score(
            encode_truth(truth, folder, 0, arguments.fps), truth, region
        ),
    }

    return {
        "style": style,
        "resolution": resolution,
        "duration": duration,
        "expected_frames": expected,
        "sampled_frames": indices,
        "canvas_region": region,
        "side_by_side": str(side_by_side.resolve()),
        "compose": composed,
        "ceiling": ceiling,
    }


async def measure_tone(manager, output_folder, inputs, fps):
    tone = inputs / "tone.flac"
    generate_tone(tone)
    prepared = await prepare_track(
        manager, output_folder, tone, None, fps, "tone.mp3"
    )
    composed = await run_compose(
        manager,
        output_folder,
        track_values(prepared, "orbital", 1280, 720, fps, "tone-compose.mp4"),
    )
    return {
        "source": probe(tone),
        "mp3": probe(prepared["audio"]),
        "mp3_samples": decoded_samples(prepared["audio"]),
        "spectrum_duration": prepared["spectrum"]["duration"],
        "spectrum_frames": len(prepared["spectrum"]["frames"]),
        "expected_frames": compose_track.count_frames(
            prepared["spectrum"]["duration"], fps
        ),
        "clip": composed["clip"],
        "compose": probe(composed["path"]),
    }


async def measure_concurrency(
    manager, output_folder, prepared, styles, resolution, fps
):
    width, height = parse_resolution(resolution)

    async def one(index, style):
        values = track_values(
            prepared,
            style,
            width,
            height,
            fps,
            f"concurrent-{index}-{style}-{resolution}.mp4",
        )
        composed = await run_compose(
            manager, output_folder, values, probe_clip=False
        )
        return {
            "style": style,
            "path": composed["path"],
            "compose_seconds": composed["compose_seconds"],
            "seconds": composed["seconds"],
        }

    with TreeMemory() as memory:
        started = perf_counter()
        outcomes = await asyncio.gather(
            *[one(index, style) for index, style in enumerate(styles)],
            return_exceptions=True,
        )
        wall = perf_counter() - started

    tracks = []

    for style, outcome in zip(styles, outcomes, strict=True):
        if isinstance(outcome, BaseException):
            tracks.append(
                {"style": style, "success": False, "error": repr(outcome)}
            )
            continue

        outcome["success"] = True
        outcome["probe"] = probe(outcome["path"])
        tracks.append(outcome)

    return {
        "resolution": resolution,
        "wall_seconds": wall,
        "peak_children_mb": megabytes(memory.children),
        "peak_total_mb": megabytes(memory.total),
        "tracks": tracks,
    }


def parse_worker_grid(text):
    return [parse_resolution(setting) for setting in text.split(",")]


async def measure_workers(output_folder, prepared, arguments, sweep, save):
    width, height = parse_resolution(arguments.worker_resolution)
    style = arguments.worker_style
    values = track_values(prepared, style, width, height, arguments.fps, None)
    duration = prepared["spectrum"]["duration"]
    folder = output_folder / "workers"
    folder.mkdir(parents=True, exist_ok=True)
    runs = sweep["runs"]
    done = {
        (run["canvas_workers"], run["patch_workers"], run["repeat"])
        for run in runs
    }

    for canvas_workers, patch_workers in parse_worker_grid(
        arguments.worker_grid
    ):
        for repeat in range(arguments.worker_repeats):
            if (canvas_workers, patch_workers, repeat) in done:
                continue

            grid = f"{canvas_workers}x{patch_workers}"
            output = (
                folder
                / f"{style}-{arguments.worker_resolution}-{grid}-{repeat}.mp4"
            )
            command = compose_command(
                arguments,
                style,
                (width, height),
                duration,
                output,
                [
                    "--canvas-workers",
                    str(canvas_workers),
                    "--patch-workers",
                    str(patch_workers),
                ],
            )
            await ensure_memory(
                arguments,
                f"workers {canvas_workers}x{patch_workers} run {repeat}",
            )
            print(
                f"workers {canvas_workers}x{patch_workers} run {repeat}",
                file=sys.stderr,
                flush=True,
            )

            with TreeMemory() as memory:
                started = perf_counter()
                log = await run_compose_script(command, values)
                seconds = perf_counter() - started

            runs.append(
                {
                    "canvas_workers": canvas_workers,
                    "patch_workers": patch_workers,
                    "repeat": repeat,
                    "seconds": seconds,
                    "real_time_factor": seconds / duration,
                    "peak_tree_mb": megabytes(memory.composers.get(style, 0)),
                    "frames": probe(output)["video"]["frames"],
                    "log": log,
                }
            )
            save()

    sweep["complete"] = True
    save()


def silence_middle(spectrum, duration):
    rate = spectrum["frame_rate"]
    count = compose_track.count_frames(duration, rate)
    frames = [list(frame) for frame in spectrum["frames"][:count]]

    for index in range(len(frames) // 3, 2 * len(frames) // 3):
        frames[index] = [0.0] * len(frames[index])

    return {
        **spectrum,
        "frames": frames,
        "frame_count": len(frames),
        "duration": len(frames) / rate,
    }


async def measure_silent(
    output_folder, prepared, style, resolution, arguments
):
    width, height = parse_resolution(resolution)
    spectrum = silence_middle(prepared["spectrum"], arguments.silent_duration)
    duration = spectrum["duration"]
    values = {
        **track_values(prepared, style, width, height, arguments.fps, None),
        "spectrum": spectrum,
    }
    folder = output_folder / "silent"
    folder.mkdir(parents=True, exist_ok=True)
    output = folder / f"{style}-{resolution}.mp4"
    command = compose_command(
        arguments, style, (width, height), duration, output
    )
    started = perf_counter()
    log = await run_compose_script(command, values)
    seconds = perf_counter() - started
    frame_count = compose_track.count_frames(duration, arguments.fps)
    indices = sample_indices(frame_count, arguments.samples)
    layout, truth = await capture_truth(
        style, values, duration, [index / arguments.fps for index in indices]
    )
    region = compose_track.pixel_region(layout["canvas"], width, height)
    frames = decode_frames(output, indices, width, height)
    quiet = [
        position
        for position, index in enumerate(indices)
        if frame_count // 3 <= index < 2 * frame_count // 3
    ]
    return {
        "style": style,
        "resolution": resolution,
        "duration": duration,
        "seconds": seconds,
        "sampled_frames": indices,
        "silent_samples": [indices[position] for position in quiet],
        "fidelity": score(frames, truth, region),
        "silent_fidelity": score(frames[quiet], truth[quiet], region),
        "log": log,
    }


def stale(entry, revision):
    return entry is None or entry.get("revision", "1") != revision


def require_prepared(prepared):
    if prepared is None:
        raise SystemExit("Run the prepare stage first")

    return prepared


def drop_stored_verdicts(results):
    for cell in results.get("cells", {}).values():
        cell.pop("passes", None)

    return results


def load_results(path, fresh):
    if fresh or not path.exists():
        return {"cells": {}}

    return drop_stored_verdicts(json.loads(path.read_text(encoding="utf-8")))


def save_results(path, results):
    path.write_text(json.dumps(results, indent=2), encoding="utf-8")


def spectrum_digest(spectrum):
    return hashlib.sha256(
        json.dumps(spectrum, sort_keys=True).encode("utf-8")
    ).hexdigest()


def decibels(value):
    if math.isinf(value):
        return "∞" if value > 0 else "−∞"

    return f"{value:.2f}"


def table_row(*cells):
    return "| " + " | ".join(str(cell) for cell in cells) + " |"


def table_header(*names, left=()):
    aligns = (
        "---" if index in left else ":---:" for index in range(len(names))
    )
    return [table_row(*names), table_row(*aligns)]


def seconds_text(value, digits=1):
    return f"{value:.{digits}f} s"


def format_prepare(prepare):
    source = prepare["source"]["audio"]["duration"]
    mp3 = prepare["mp3"]["audio"]["duration"]
    digest = prepare["spectrum_sha256"][:16]

    return [
        *table_header("Input", "Value", left={1}),
        table_row(
            "Source",
            f"`{prepare['source_path']}`, {seconds_text(source, 3)}",
        ),
        table_row(
            "Prepared mp3",
            f"`{prepare['audio']}`, stream {seconds_text(mp3, 6)},"
            f" {prepare['mp3_samples']} decoded samples at 44.1 kHz",
        ),
        table_row(
            "Spectrum",
            f"duration {seconds_text(prepare['spectrum_duration'], 6)},"
            f" {prepare['spectrum_frames']} frames, sha256 `{digest}`",
        ),
        table_row("Cover", f"`{prepare['cover']}`"),
        "",
    ]


def format_cells(cells):
    lines = table_header(
        "Style",
        "Size",
        "Compose full",
        "Compose canvas",
        "Compose canvas min",
        "Truth via crf 17 full / canvas",
        "Truth via yuv420p full / canvas",
        "Compose canvas − yuv420p ceiling",
        "Compose canvas − crf 17 ceiling",
    )

    for cell in cells:
        fidelity = cell["compose"]["fidelity"]
        encoded = cell["ceiling"]["crf17"]
        subsampled = cell["ceiling"]["yuv420p"]
        lines.append(
            table_row(
                cell["style"],
                cell["resolution"],
                decibels(fidelity["full"]),
                decibels(fidelity["canvas"]),
                decibels(fidelity["canvas_min"]),
                f"{decibels(encoded['full'])} / {decibels(encoded['canvas'])}",
                f"{decibels(subsampled['full'])}"
                f" / {decibels(subsampled['canvas'])}",
                decibels(fidelity["canvas"] - subsampled["canvas"]),
                decibels(fidelity["canvas"] - encoded["canvas"]),
            )
        )

    lines += [
        "",
        *table_header(
            "Style",
            "Size",
            "Expected frames",
            "Composed clip frames",
            "Compose mp4 frames",
            "Compose audio",
        ),
    ]

    for cell in cells:
        muxed = cell["compose"]["probe"]
        lines.append(
            table_row(
                cell["style"],
                cell["resolution"],
                cell["expected_frames"],
                cell["compose"]["clip"]["video"]["frames"],
                muxed["video"]["frames"],
                seconds_text(muxed["audio"]["duration"], 3),
            )
        )

    lines += [
        "",
        *table_header(
            "Style",
            "Size",
            "Compose wall (compose + mux)",
            "Compose real-time factor",
            "Peak RAM compose (children)",
        ),
    ]

    for cell in cells:
        compose = cell["compose"]
        lines.append(
            table_row(
                cell["style"],
                cell["resolution"],
                f"{seconds_text(compose['seconds'])}"
                f" ({compose['compose_seconds']:.1f}"
                f" + {compose['mux_seconds']:.1f})",
                f"{compose['seconds'] / cell['duration']:.3f}",
                f"{compose['peak_children_mb']} MB",
            )
        )

    return [*lines, ""]


def format_sweeps(sweeps):
    lines = table_header(
        "Cell",
        "Revision",
        "Canvas × patch workers",
        "Run",
        "Wall",
        "Real-time factor",
        "Peak RAM (tree)",
        "Frames",
    )

    for sweep in sweeps:
        for run in sweep["runs"]:
            lines.append(
                table_row(
                    f"{sweep['style']} {sweep['resolution']}",
                    sweep["revision"],
                    f"{run['canvas_workers']} × {run['patch_workers']}",
                    run["repeat"],
                    seconds_text(run["seconds"]),
                    f"{run['real_time_factor']:.3f}",
                    f"{run['peak_tree_mb']} MB",
                    run["frames"],
                )
            )

    return [*lines, ""]


def format_silent(silent):
    lines = table_header(
        "Silent-middle track",
        "Size",
        "Revision",
        "Full",
        "Canvas",
        "Canvas min",
        "Silent samples canvas",
        "Calibration",
        left={7},
    )

    for track in silent:
        fidelity = track["fidelity"]
        lines.append(
            table_row(
                track["style"],
                track["resolution"],
                track["revision"],
                decibels(fidelity["full"]),
                decibels(fidelity["canvas"]),
                decibels(fidelity["canvas_min"]),
                decibels(track["silent_fidelity"]["canvas"]),
                " ".join(track["log"]),
            )
        )

    return [*lines, ""]


def format_tone(tone):
    mp3 = tone["mp3"]["audio"]
    clip = tone["clip"]["video"]
    video = tone["compose"]["video"]
    audio = tone["compose"]["audio"]

    return [
        *table_header("Tone stage", "Duration", "Frames"),
        table_row(
            "Source flac",
            seconds_text(tone["source"]["audio"]["duration"], 6),
            "",
        ),
        table_row(
            "Prepared mp3",
            f"{seconds_text(mp3['duration'], 6)} (start {mp3['start_time']})",
            f"{tone['mp3_samples']} decoded samples",
        ),
        table_row(
            "Spectrum",
            seconds_text(tone["spectrum_duration"], 6),
            f"{tone['spectrum_frames']} spectrum frames,"
            f" expected video {tone['expected_frames']}",
        ),
        table_row(
            "Composed clip",
            seconds_text(clip["duration"], 6),
            clip["frames"],
        ),
        table_row(
            "Compose mp4 video / audio",
            f"{video['duration']:.6f} / {seconds_text(audio['duration'], 6)}",
            video["frames"],
        ),
        "",
    ]


def format_concurrency(concurrency, duration):
    resolution = concurrency["resolution"]
    lines = table_header(
        "Track",
        "Size",
        "Success",
        "Compose / total wall",
        "Real-time factor",
        "Frames",
    )

    for track in concurrency["tracks"]:
        if not track["success"]:
            lines.append(
                table_row(
                    track["style"],
                    resolution,
                    f"no: {track['error']}",
                    "",
                    "",
                    "",
                )
            )
            continue

        real_time_factor = (
            f"{track['seconds'] / duration:.3f}" if duration else "n/a"
        )
        lines.append(
            table_row(
                track["style"],
                resolution,
                "yes",
                f"{track['compose_seconds']:.1f}"
                f" / {seconds_text(track['seconds'])}",
                real_time_factor,
                track["probe"]["video"]["frames"],
            )
        )

    return [
        *lines,
        "",
        f"All tracks: wall {seconds_text(concurrency['wall_seconds'])},"
        f" peak RAM of all children {concurrency['peak_children_mb']} MB,"
        f" harness plus children {concurrency['peak_total_mb']} MB.",
    ]


def format_report(results):
    lines = []
    prepare = results.get("prepare")

    if prepare:
        lines += format_prepare(prepare)

    cells = list(results.get("cells", {}).values())

    if cells:
        lines += format_cells(cells)

    sweeps = list(results.get("worker_sweeps", {}).values())

    if "workers" in results:
        sweeps.insert(0, results["workers"])

    if sweeps:
        lines += format_sweeps(sweeps)

    silent = list(results.get("silent", {}).values())

    if silent:
        lines += format_silent(silent)

    tone = results.get("tone")

    if tone:
        lines += format_tone(tone)

    concurrency = results.get("concurrency")

    if concurrency:
        duration = prepare["spectrum_duration"] if prepare else 0
        lines += format_concurrency(concurrency, duration)

    return "\n".join(lines) + "\n"


async def run(arguments):
    os.chdir(ROOT)
    output_folder = Path(arguments.output_folder)
    inputs = output_folder / "inputs"
    inputs.mkdir(parents=True, exist_ok=True)
    results_path = output_folder / "results.json"
    spectrum_path = output_folder / "spectrum.json"
    results = load_results(results_path, arguments.fresh)
    stages = arguments.stages.split(",")
    manager = open_manager(output_folder)
    prepared = None

    if "prepare" in stages and (
        "prepare" not in results or not spectrum_path.exists()
    ):
        await ensure_memory(arguments, "prepare")
        source = inputs / "signal.flac"
        cover = inputs / "cover.png"
        generate_signal(source, arguments.duration)
        generate_cover(cover)
        prepared = await prepare_track(
            manager,
            output_folder,
            source,
            cover,
            arguments.fps,
            "signal.mp3",
        )
        spectrum_path.write_text(
            json.dumps(prepared["spectrum"]), encoding="utf-8"
        )
        results["prepare"] = {
            "source_path": str(source.resolve()),
            "source": probe(source),
            "audio": prepared["audio"],
            "mp3": probe(prepared["audio"]),
            "mp3_samples": decoded_samples(prepared["audio"]),
            "cover": prepared["cover"],
            "spectrum_duration": prepared["spectrum"]["duration"],
            "spectrum_frames": len(prepared["spectrum"]["frames"]),
            "spectrum_sha256": spectrum_digest(prepared["spectrum"]),
        }
        save_results(results_path, results)

    if "prepare" in results and spectrum_path.exists():
        prepared = {
            "audio": results["prepare"]["audio"],
            "cover": results["prepare"]["cover"],
            "spectrum": json.loads(spectrum_path.read_text(encoding="utf-8")),
        }

    if "tone" in stages and "tone" not in results:
        await ensure_memory(arguments, "tone")
        results["tone"] = await measure_tone(
            manager, output_folder, inputs, arguments.fps
        )
        save_results(results_path, results)

    if "cells" in stages:
        grid = [
            (style, resolution)
            for resolution in arguments.resolutions.split(",")
            for style in arguments.styles.split(",")
        ]
        grid += [
            (style, resolution)
            for resolution in filter(
                None, arguments.portrait_resolutions.split(",")
            )
            for style in filter(None, arguments.portrait_styles.split(","))
        ]

        for style, resolution in grid:
            key = f"{style}-{resolution}"
            previous = results["cells"].get(key)

            if not stale(previous, arguments.revision):
                continue

            await ensure_memory(arguments, key)
            print(f"measuring {key}", file=sys.stderr, flush=True)
            cell = await measure_cell(
                manager,
                output_folder,
                require_prepared(prepared),
                style,
                resolution,
                arguments,
            )
            cell["revision"] = arguments.revision
            results["cells"][key] = cell
            save_results(results_path, results)

    sweeps = results.setdefault("worker_sweeps", {})
    sweep_key = f"{arguments.worker_style}-{arguments.worker_resolution}"

    if "workers" in stages and (
        stale(sweeps.get(sweep_key), arguments.revision)
        or not sweeps[sweep_key].get("complete")
    ):
        if stale(sweeps.get(sweep_key), arguments.revision):
            sweeps[sweep_key] = {
                "style": arguments.worker_style,
                "resolution": arguments.worker_resolution,
                "revision": arguments.revision,
                "runs": [],
            }

        await measure_workers(
            output_folder,
            require_prepared(prepared),
            arguments,
            sweeps[sweep_key],
            lambda: save_results(results_path, results),
        )

    if "concurrency" in stages and stale(
        results.get("concurrency"), arguments.revision
    ):
        await ensure_memory(arguments, "concurrency")
        results["concurrency"] = await measure_concurrency(
            manager,
            output_folder,
            require_prepared(prepared),
            arguments.concurrency_styles.split(","),
            arguments.concurrency_resolution,
            arguments.fps,
        )
        results["concurrency"]["revision"] = arguments.revision
        save_results(results_path, results)

    if "silent" in stages:
        tracks = results.setdefault("silent", {})

        for resolution in arguments.silent_resolutions.split(","):
            for style in arguments.silent_styles.split(","):
                key = f"{style}-{resolution}"

                if not stale(tracks.get(key), arguments.revision):
                    continue

                await ensure_memory(arguments, f"silent {key}")
                print(f"measuring silent {key}", file=sys.stderr, flush=True)
                tracks[key] = await measure_silent(
                    output_folder,
                    require_prepared(prepared),
                    style,
                    resolution,
                    arguments,
                )
                tracks[key]["revision"] = arguments.revision
                save_results(results_path, results)

    if "report" in stages:
        save_results(results_path, results)
        report = format_report(results)
        (output_folder / "report.md").write_text(report, encoding="utf-8")
        sys.stdout.buffer.write(report.encode("utf-8"))


def main():
    asyncio.run(run(parse_arguments()))


if __name__ == "__main__":
    main()
