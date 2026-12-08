[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# Playlister

트랙 목록을 하나의 연속된 비디오로 렌더하는 model-compose 워크플로와 브라우저 에디터입니다. 트랙마다 yt-dlp가 지원하는 사이트의 링크를 넣거나 오디오 파일이나 비디오 파일을 올리면 됩니다.

## 의존성

| 의존성 | 쓰는 곳 | 버전 |
| :---: | --- | :---: |
| Python | model-compose 서비스와 프레임 합성 스크립트를 실행합니다. | 3.12 이상 |
| [model-compose](https://github.com/hanyeol/model-compose) | 워크플로, HTTP API, 에디터를 띄우고 `requirements.txt`로 함께 설치됩니다. | 0.4.128 |
| Node.js, `npm` | `model-compose up`마다 템플릿과 에디터를 빌드하고 `package-lock.json`이 바뀌면 npm 패키지를 설치합니다. | 22.18 이상 |
| `ffmpeg`, `ffprobe` | 오디오를 준비하고 트랙 클립을 인코딩해 하나로 이어붙입니다. | ✗ |
| Google Chrome | 로그인이 필요한 링크에서 로그인할 창을 엽니다. | ✗ |
| `deno` 같은 JS 런타임 | yt-dlp가 YouTube 링크를 처리할 때 씁니다. | ✗ |
| Playwright Chromium | 템플릿을 열어 프레임을 그리고 `빠른 시작`에서 설치합니다. | ✗ |

Node.js, `ffmpeg`, `ffprobe`, JS 런타임은 `PATH`에 있어야 합니다.

## 빠른 시작

이 리포지터리 클론:

```bash
git clone https://github.com/MindrLabs/playlister.git
cd playlister
```

가상 환경 생성과 활성화:

```bash
python -m venv .venv
source .venv/bin/activate
```

Windows PowerShell에서 활성화:

```powershell
.venv/Scripts/Activate.ps1
```

패키지와 프레임 합성용 브라우저 설치:

```bash
python -m pip install -r requirements.txt
python -m playwright install chromium
```

실행:

```bash
model-compose up
```

에디터 주소는 <http://localhost:8080>, API 주소는 <http://localhost:8080/api>, 핫 리로드되는 에디터 개발 서버 주소는 <http://localhost:5173>입니다. 첫 실행은 npm 패키지 설치까지 진행해 느린 편입니다.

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

| 입력 필드 | 설명 | 위치 | 선택 |
| --- | --- | :---: | :---: |
| `url` | yt-dlp가 지원하는 사이트의 링크입니다. | `tracks[]` | `audio_path`가 없으면 ✗ |
| `audio_path` | 서버가 직접 여는 오디오·비디오 파일 경로입니다. | `tracks[]` | `url`이 없으면 ✗ |
| `title`, `artist` | 기본값은 `Untitled`, `Unknown Artist`입니다. | `tracks[]` | ✓ |
| `cover_image` | URL이 아닌 파일시스템 경로입니다. `orbital`·`dappled`·`wobbly`만 그리고 생략하면 커버 아트 없이 렌더합니다. | `tracks[]` | ✓ |
| `colors` | 그 트랙의 팔레트(`primary`, `secondary`, `accent`, `text`)입니다. | `tracks[]` | ✓ |
| `style` | `orbital`·`rippled`·`angular`·`receding`·`veiled`·`dappled`·`wobbly` 중 하나이고 기본값은 `orbital`입니다. | `input` | ✓ |
| `fps` | `24`·`30`·`60` 중 하나이고 기본값은 `30`입니다. | `input` | ✓ |
| `width`, `height` | 기본값은 `1280`, `720`입니다. | `input` | ✓ |
| `band_count` | 스펙트럼 밴드 수이고 기본값은 `32`입니다. 템플릿이 스타일에 맞는 수로 리샘플링합니다. | `input` | ✓ |

| 응답 필드 | 설명 |
| --- | --- |
| `path` | 완성된 비디오의 경로 |
| `url` | 완성된 비디오를 제공하는 URL |

## 환경 구성

| 변수 | 설명 | 기본값 |
| :---: | --- | :---: |
| `PYTHON` | 프레임 합성과 링크 정보 읽기를 실행할 파이썬입니다. Windows에서는 가상 환경을 활성화해도 `python`이 기본 설치본으로 잡히므로 `.env`에 `PYTHON=./.venv/Scripts/python.exe`를 적습니다. | `python` |
| `RENDER_CONCURRENCY` | 동시에 렌더할 트랙 수입니다. 늘리면 CPU보다 RAM이 먼저 부족해집니다. | `2` |
| `COMPOSE_TIMEOUT` | 트랙 하나가 프레임 합성에 쓸 수 있는 시간입니다. 긴 트랙이 중단되면 늘립니다. | `2h` |
| `COMPOSE_CANVAS_WORKERS` | 프레임 합성에서 캔버스를 그리는 브라우저 페이지 수입니다. | `2` |
| `COMPOSE_PATCH_WORKERS` | 프레임 합성에서 캔버스 밖의 바뀌는 영역을 찍는 브라우저 페이지 수입니다. | `4` |
| `BROWSER_CHANNEL` | 로그인할 때 띄울 브라우저입니다. | `chrome` |
| `BROWSER_PROFILE` | 로그인 상태를 남겨 둘 브라우저 프로필의 절대 경로입니다. 비우면 서비스가 꺼질 때 로그인도 함께 사라집니다. | ✗ |
| `PORT` | HTTP API와 에디터 포트입니다. | `8080` |
| `WEB_PORT` | 핫 리로드되는 에디터 개발 서버 포트입니다. | `5173` |

## 참고 사항

- 각 사이트의 이용약관을 지키고 권리를 가진 오디오, 비디오, 커버만 사용하세요.
- 올린 파일, 커버, 내려받은 오디오, 완성된 비디오는 모두 `output/`에 쌓이므로 필요 없는 파일은 직접 지우세요.
- HTTP에서 `output_only`를 켜고 실행할 때 로그인한 세션이 필요한 링크를 만나면 태스크가 멈추고 `task_id`가 담긴 `202` 응답이 오므로 로그인한 뒤 `POST /api/tasks/<task_id>/resume`에 `{}`나 `{"answer":{"<인터럽트 ID>":...}}`를 보내 재개하세요.
