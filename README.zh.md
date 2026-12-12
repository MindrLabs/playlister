[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# Playlister

把一串曲目渲染成一段连续视频的 model-compose 工作流和浏览器编辑器。每首曲目可以是 yt-dlp 支持的任意网站的链接，也可以是你上传的音频或视频文件。

![Playlister 演示](docs/demo.gif)

## 依赖

| 依赖 | 版本 |
| :---: | :---: |
| Python | 3.12 或更高 |
| [uv](https://github.com/astral-sh/uv) | ✗ |
| [model-compose](https://github.com/hanyeol/model-compose) | 0.4.128 |
| Node.js、`npm` | 22.18 或更高 |
| `ffmpeg`、`ffprobe` | ✗ |
| Google Chrome | ✗ |
| `deno` 之类的 JS 运行时 | ✗ |
| Playwright Chromium | ✗ |

Node.js、`ffmpeg`、`ffprobe` 和 JS 运行时必须在 `PATH` 中。Google Chrome 只在遇到需要登录的链接时打开，可以用 `BROWSER_CHANNEL` 换成其他浏览器。JS 运行时只在 yt-dlp 处理 YouTube 链接时使用。

## 快速开始

克隆此仓库：

```bash
git clone https://github.com/MindrLabs/playlister.git
cd playlister
```

安装依赖包：

```bash
uv sync
```

运行：

```bash
uv run model-compose up
```

编辑器地址为 <http://localhost:8080>，API 地址为 <http://localhost:8080/api>，热重载的编辑器开发服务器地址为 <http://localhost:5173>。第一次运行还会安装 npm 依赖包和帧合成用的 Chromium，所以比较慢。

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

| 输入字段 | 说明 | 位置 | 可选 |
| --- | --- | :---: | :---: |
| `url` | yt-dlp 支持的网站的链接。 | `tracks[]` | 没有 `audio_path` 时 ✗ |
| `audio_path` | 服务端直接打开的音频或视频文件路径。 | `tracks[]` | 没有 `url` 时 ✗ |
| `title`、`artist` | 默认值 `Untitled`、`Unknown Artist`。 | `tracks[]` | ✓ |
| `cover_image` | 是文件系统路径而不是 URL，只有 `orbital`、`dappled`、`wobbly` 会绘制，省略时在没有封面图的情况下渲染。 | `tracks[]` | ✓ |
| `colors` | 该曲目的配色（`primary`、`secondary`、`accent`、`text`）。 | `tracks[]` | ✓ |
| `style` | `orbital`、`rippled`、`angular`、`receding`、`veiled`、`dappled`、`wobbly` 之一，默认值 `orbital`。 | `input` | ✓ |
| `fps` | `24`、`30`、`60` 之一，默认值 `30`。 | `input` | ✓ |
| `width`、`height` | 默认值 `1280`、`720`。 | `input` | ✓ |

| 响应字段 | 说明 |
| --- | --- |
| `path` | 成品视频的路径 |
| `url` | 提供成品视频的 URL |

## 环境配置

| 变量 | 说明 | 默认值 |
| :---: | --- | :---: |
| `PYTHON` | 运行帧合成和读取链接信息的 Python。在 Windows 上即使通过 `uv run` 运行，`python` 也会指向系统安装的版本，所以要在 `.env` 里写上 `PYTHON=./.venv/Scripts/python.exe`。 | `python` |
| `RENDER_BATCH_SIZE` | 同时渲染的曲目数。调高后先耗尽的是内存而不是 CPU。 | `2` |
| `COMPOSE_TIMEOUT` | 单首曲目在帧合成上最多能花的时间。长曲目被终止时调大。 | `2h` |
| `COMPOSE_CANVAS_WORKERS` | 帧合成时绘制画布的浏览器页面数。 | `2` |
| `COMPOSE_PATCH_WORKERS` | 帧合成时截取画布之外变化区域的浏览器页面数。 | `4` |
| `BROWSER_CHANNEL` | 登录时打开的浏览器。 | `chrome` |
| `BROWSER_PERSISTENT_DIR` | 保存登录状态的浏览器配置目录的绝对路径。留空时服务停止后登录状态也会丢失。 | ✗ |
| `PORT` | HTTP API 和编辑器使用的端口。 | `8080` |
| `WEB_PORT` | 热重载的编辑器开发服务器使用的端口。 | `5173` |

## 流程

```text
resolve-sources（yt-dlp）
  ↓
每首曲目跑 render-track
  ├→ normalize-audio（loudnorm）
  │    ↓
  │  extract-spectrum
  │    ↓
  │  compose-frames（在无头 Chromium 中播放带封面的风格模板）
  │    ↓
  │  encode → 片段
  ↓
merge（ffmpeg concat）
  ↓
MP4
```

## 注意事项

- 请遵守各网站的使用条款，只使用你拥有权利的音频、视频和封面。
- 上传的文件、封面、下载的音频和成品视频都会堆在 `output/` 里，不需要的请自行删除。
- 通过 HTTP 并开启 `output_only` 运行时遇到需要已登录会话的链接，任务会暂停并返回带有 `task_id` 的 `202` 响应，登录后向 `POST /api/tasks/<task_id>/resume` 发送 `{}` 或 `{"answer":{"<中断 ID>":...}}` 继续。
