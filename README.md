[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# Playlister

A model-compose workflow and browser editor that render a list of tracks into one continuous video. Each track is a link to any site yt-dlp supports, or an audio or video file you upload.

## Dependencies

| Dependency | Used for | Version |
| :---: | --- | :---: |
| Python | Runs the model-compose service and the frame composition script. | 3.12 or later |
| [model-compose](https://github.com/hanyeol/model-compose) | Serves the workflows, the HTTP API and the editor. Installed with `requirements.txt`. | 0.4.128 |
| Node.js, `npm` | Every `model-compose up` builds the templates and the editor, and installs the npm packages when `package-lock.json` changes. | 22.18 or later |
| `ffmpeg`, `ffprobe` | Prepares the audio, encodes each track clip and joins them into one. | ✗ |
| Google Chrome | Opens the sign-in window for links that need you to sign in. | ✗ |
| A JS runtime such as `deno` | Lets yt-dlp handle YouTube links. | ✗ |
| Playwright Chromium | Opens the templates to draw the frames. Installed in `Quick Start`. | ✗ |

Node.js, `ffmpeg`, `ffprobe` and the JS runtime must be in your `PATH`.

## Quick Start

Clone this repository:

```bash
git clone https://github.com/MindrLabs/playlister.git
cd playlister
```

Create and activate a virtual environment:

```bash
python -m venv .venv
source .venv/bin/activate
```

Activate it on Windows PowerShell:

```powershell
.venv/Scripts/Activate.ps1
```

Install the packages and the browser for frame composition:

```bash
python -m pip install -r requirements.txt
python -m playwright install chromium
```

Run it:

```bash
model-compose up
```

The editor opens at <http://localhost:8080>, the API listens on <http://localhost:8080/api> and the hot-reloading editor dev server runs at <http://localhost:5173>. The first run also installs the npm packages, so it is slow.

## HTTP API

```bash
curl -X POST http://localhost:8080/api/workflows/runs \
  -H 'Content-Type: application/json' \
  -d '{"workflow_id":"render-playlist","wait_for_completion":true,"output_only":true,
       "input":{"fps":30,"width":1080,"height":1920,
                "tracks":[{"url":"https://www.youtube.com/watch?v=...",
                           "title":"Track Title","artist":"Artist Name"},
                          {"audio_path":"/path/to/track.mp3"}]}}'
```

| Input field | Description | Location | Optional |
| --- | --- | :---: | :---: |
| `url` | Link to a site yt-dlp supports. | `tracks[]` | ✗ without `audio_path` |
| `audio_path` | Path of an audio or video file the server opens directly. | `tracks[]` | ✗ without `url` |
| `title`, `artist` | Defaults `Untitled` and `Unknown Artist`. | `tracks[]` | ✓ |
| `cover_image` | A filesystem path rather than a URL. Only `orbital`, `dappled` and `wobbly` draw it, and the frame renders without cover art when omitted. | `tracks[]` | ✓ |
| `colors` | That track's palette (`primary`, `secondary`, `accent`, `text`). | `tracks[]` | ✓ |
| `style` | One of `orbital`, `rippled`, `angular`, `receding`, `veiled`, `dappled` and `wobbly`, default `orbital`. | `input` | ✓ |
| `fps` | One of `24`, `30` and `60`, default `30`. | `input` | ✓ |
| `width`, `height` | Defaults `1280` and `720`. | `input` | ✓ |
| `band_count` | The number of spectrum bands, default `32`. Each template resamples them to the count its style needs. | `input` | ✓ |

| Response field | Description |
| --- | --- |
| `path` | Path of the finished video |
| `url` | URL the finished video is served at |

## Environment Configuration

| Variable | Description | Default |
| :---: | --- | :---: |
| `PYTHON` | The Python that runs frame composition and reads link details. On Windows `python` resolves to the base install even inside an active virtual environment, so put `PYTHON=./.venv/Scripts/python.exe` in `.env`. | `python` |
| `RENDER_CONCURRENCY` | How many tracks render at once. Raise it and RAM runs out before CPU does. | `2` |
| `COMPOSE_TIMEOUT` | How long one track may spend in frame composition. Raise it when long tracks get stopped. | `2h` |
| `COMPOSE_CANVAS_WORKERS` | How many browser pages draw the canvas during frame composition. | `2` |
| `COMPOSE_PATCH_WORKERS` | How many browser pages capture the changing regions outside the canvas during frame composition. | `4` |
| `BROWSER_CHANNEL` | The browser opened for sign-in. | `chrome` |
| `BROWSER_PROFILE` | Absolute path of a browser profile that keeps you signed in. When empty, the sign-in is lost when the service stops. | ✗ |
| `PORT` | The port the HTTP API and the editor are served on. | `8080` |
| `WEB_PORT` | The port of the hot-reloading editor dev server. | `5173` |

## Notes

- Respect each site's terms of use and only use audio, video and covers you have the rights to.
- Uploaded files, covers, downloaded audio and finished videos all pile up in `output/`, so delete what you no longer need yourself.
- Over HTTP with `output_only` on, a link that needs a signed-in session pauses the task and returns a `202` response with its `task_id`, so sign in, then resume it by sending `{}` or `{"answer":{"<interrupt id>":...}}` to `POST /api/tasks/<task_id>/resume`.
