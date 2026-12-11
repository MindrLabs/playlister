import type { ColorRole } from '@playlister/templates/shared/constants.ts'

export type Locale = 'ko' | 'zh' | 'en'

export interface Messages {
  header: {
    style: string
    ratio: string
    resolution: string
    fps: string
    rendering: string
    render: string
  }
  addTrack: {
    link: string
    upload: string
  }
  preview: {
    label: string
    frame: string
    empty: string
  }
  trackList: {
    label: string
  }
  track: {
    name: (position: string) => string
    field: (name: string, label: string) => string
    reorder: (name: string) => string
    colors: (name: string) => string
    remove: (name: string) => string
    unused: (label: string) => string
    changeCover: string
    addCover: string
    title: string
    artist: string
    loading: string
    colorRoles: Record<ColorRole, string>
  }
  render: {
    running: string
    cancelling: string
    resuming: string
    waiting: string
    done: string
    cancelled: string
    failed: string
    disconnected: string
  }
  renderActions: {
    cancel: string
    resume: string
    download: string
    close: string
  }
  status: {
    pending: string
    invalidLink: string
    missingSource: string
    lostFile: string
    lostCover: string
  }
  source: {
    link: string
    file: string
    cover: string
  }
}

const FALLBACK_LOCALE: Locale = 'en'

const MESSAGES: Record<Locale, Messages> = {
  ko: {
    header: {
      style: '스타일',
      ratio: '비율',
      resolution: '해상도',
      fps: '초당 프레임',
      rendering: '만드는 중…',
      render: '영상 만들기',
    },
    addTrack: {
      link: '곡 링크로 추가',
      upload: '파일 올리기',
    },
    preview: {
      label: '미리보기',
      frame: '곡 미리보기',
      empty:
        '링크 칸에 영상 링크를 붙여 넣거나 오디오 파일을 끌어다 놓으면 여기서 미리 볼 수 있어요',
    },
    trackList: {
      label: '곡. 위에서 아래 순서로 이어 붙어요',
    },
    track: {
      name: (position) => `${position}번 곡`,
      field: (name, label) => `${name} ${label}`,
      reorder: (name) => `${name} 순서 바꾸기. 끌거나 위·아래 화살표`,
      colors: (name) => `${name} 색`,
      remove: (name) => `${name} 빼기`,
      unused: (label) => `${label}. 이 스타일에서는 안 쓰여요`,
      changeCover: '커버 바꾸기',
      addCover: '커버 넣기',
      title: '제목',
      artist: '아티스트',
      loading: '불러오는 중…',
      colorRoles: {
        primary: '배경',
        secondary: '바탕 면',
        accent: '강조',
        text: '글자',
      },
    },
    render: {
      running: '영상을 만들고 있어요.',
      cancelling: '취소하는 중이에요.',
      resuming: '이어서 만드는 중이에요.',
      waiting:
        '다음 단계로 넘어가기 전에 기다리고 있어요. 열린 Chrome 창에서 로그인했다면 계속하기를 눌러 주세요.',
      done: '영상을 만들었어요.',
      cancelled: '영상 만들기를 취소했어요.',
      failed:
        '영상을 만들지 못했어요. model-compose 로그에서 실패한 단계를 확인한 뒤 다시 만들어 주세요.',
      disconnected:
        '영상을 만드는 model-compose와 연결이 끊겼어요. model-compose가 실행 중인지 확인해 주세요.',
    },
    renderActions: {
      cancel: '취소',
      resume: '계속하기',
      download: 'MP4 내려받기',
      close: '닫기',
    },
    status: {
      pending: '곡 정보를 불러오는 중이에요. 끝나면 다시 눌러 주세요.',
      invalidLink: 'http:// 나 https:// 로 시작하는 링크를 넣어 주세요.',
      missingSource: '불러오지 못한 곡이 있어요. 그 곡을 빼거나 다시 추가해 주세요.',
      lostFile: '새로 고치는 동안 올리던 파일을 잃어버렸어요. 그 파일을 다시 올려 주세요.',
      lostCover: '새로 고치는 동안 올리던 커버 이미지를 잃어버렸어요. 커버를 다시 올려 주세요.',
    },
    source: {
      link: '링크 정보를 읽지 못했어요. 로그인이 필요한 사이트면 영상을 만들 때 로그인 창이 열려요.',
      file: '파일을 읽지 못했어요. 오디오나 비디오 파일인지 확인해 주세요.',
      cover: '커버 이미지를 읽지 못했어요. PNG, JPEG, WebP 파일로 다시 올려 주세요.',
    },
  },
  zh: {
    header: {
      style: '风格',
      ratio: '画面比例',
      resolution: '分辨率',
      fps: '帧率',
      rendering: '正在生成…',
      render: '生成视频',
    },
    addTrack: {
      link: '通过链接添加歌曲',
      upload: '上传文件',
    },
    preview: {
      label: '预览',
      frame: '歌曲预览',
      empty: '在链接栏粘贴视频链接，或把音频文件拖到这里，就能在这里预览',
    },
    trackList: {
      label: '歌曲，按从上到下的顺序连续播放',
    },
    track: {
      name: (position) => `第 ${position} 首`,
      field: (name, label) => `${name}：${label}`,
      reorder: (name) => `调整${name}的顺序。可拖动，或使用上下方向键`,
      colors: (name) => `${name}的颜色`,
      remove: (name) => `移除${name}`,
      unused: (label) => `${label}。此风格不使用该颜色`,
      changeCover: '更换封面',
      addCover: '添加封面',
      title: '标题',
      artist: '艺人',
      loading: '正在读取…',
      colorRoles: {
        primary: '背景',
        secondary: '底色',
        accent: '强调色',
        text: '文字',
      },
    },
    render: {
      running: '正在生成视频。',
      cancelling: '正在取消。',
      resuming: '正在继续生成。',
      waiting: '正在等待进入下一步。如果已在打开的 Chrome 窗口中登录，请点击“继续”。',
      done: '视频已生成。',
      cancelled: '已取消生成视频。',
      failed: '视频生成失败。请在 model-compose 日志中查看失败的步骤，然后重新生成。',
      disconnected: '与负责生成视频的 model-compose 断开了连接。请确认 model-compose 正在运行。',
    },
    renderActions: {
      cancel: '取消',
      resume: '继续',
      download: '下载 MP4',
      close: '关闭',
    },
    status: {
      pending: '正在读取歌曲信息，完成后请再点一次。',
      invalidLink: '请输入以 http:// 或 https:// 开头的链接。',
      missingSource: '有歌曲未能读取。请移除该歌曲或重新添加。',
      lostFile: '刷新页面时，正在上传的文件丢失了。请重新上传该文件。',
      lostCover: '刷新页面时，正在上传的封面图片丢失了。请重新上传封面。',
    },
    source: {
      link: '无法读取链接信息。如果该网站需要登录，生成视频时会打开登录窗口。',
      file: '无法读取文件。请确认它是音频或视频文件。',
      cover: '无法读取封面图片。请重新上传 PNG、JPEG 或 WebP 文件。',
    },
  },
  en: {
    header: {
      style: 'Style',
      ratio: 'Aspect ratio',
      resolution: 'Resolution',
      fps: 'Frame rate',
      rendering: 'Rendering…',
      render: 'Render video',
    },
    addTrack: {
      link: 'Add a track from a link',
      upload: 'Upload files',
    },
    preview: {
      label: 'Preview',
      frame: 'Track preview',
      empty: 'Paste a video link into the link field or drop an audio file to preview it here',
    },
    trackList: {
      label: 'Tracks, played back to back from top to bottom',
    },
    track: {
      name: (position) => `Track ${position}`,
      field: (name, label) => `${name}: ${label}`,
      reorder: (name) => `Reorder ${name}. Drag it or use the up and down arrow keys`,
      colors: (name) => `${name} colors`,
      remove: (name) => `Remove ${name}`,
      unused: (label) => `${label}. Not used by this style`,
      changeCover: 'Change cover',
      addCover: 'Add cover',
      title: 'Title',
      artist: 'Artist',
      loading: 'Loading…',
      colorRoles: {
        primary: 'Background',
        secondary: 'Surface',
        accent: 'Accent',
        text: 'Text',
      },
    },
    render: {
      running: 'Rendering your video.',
      cancelling: 'Cancelling.',
      resuming: 'Picking up where it left off.',
      waiting:
        'Waiting before the next step. If you signed in through the Chrome window that opened, press Continue.',
      done: 'Your video is ready.',
      cancelled: 'Rendering was cancelled.',
      failed:
        'The video could not be rendered. Check the model-compose logs for the failed step, then try again.',
      disconnected:
        'Lost the connection to model-compose, which renders the video. Make sure model-compose is running.',
    },
    renderActions: {
      cancel: 'Cancel',
      resume: 'Continue',
      download: 'Download MP4',
      close: 'Close',
    },
    status: {
      pending: 'Still loading track details. Try again once they finish.',
      invalidLink: 'Enter a link that starts with http:// or https://.',
      missingSource: 'Some tracks could not be loaded. Remove them or add them again.',
      lostFile:
        'A file that was uploading was lost when the page reloaded. Please upload it again.',
      lostCover:
        'A cover image that was uploading was lost when the page reloaded. Please upload it again.',
    },
    source: {
      link: "Couldn't read the link. If the site needs you to sign in, a sign-in window opens when you render.",
      file: "Couldn't read the file. Make sure it's an audio or video file.",
      cover: "Couldn't read the cover image. Upload it again as PNG, JPEG or WebP.",
    },
  },
}

function isLocale(value: string): value is Locale {
  return Object.hasOwn(MESSAGES, value)
}

export function detectLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.split('-')[0].toLowerCase()

    if (isLocale(primary)) return primary
  }

  return FALLBACK_LOCALE
}

export const locale = detectLocale([...(navigator.languages ?? []), navigator.language])

export const messages = MESSAGES[locale]
