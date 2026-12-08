import { useMemo, useRef, type CSSProperties } from 'react'

import {
  DEFAULT_ARTIST,
  DEFAULT_TITLE,
  SCREEN_RATIOS,
  STYLE_BAND_COUNTS,
  STYLE_USES_COVER,
} from '@playlister/templates/shared/constants.ts'

import { effective } from '../lib/track.ts'
import { trackColors, useStore } from '../store/useStore.ts'
import { usePreview, type PreviewProperties } from './usePreview.ts'

const PREVIEW_EDGE = 440

export function Preview() {
  const settings = useStore((state) => state.settings)
  const tracks = useStore((state) => state.tracks)
  const selectedId = useStore((state) => state.selectedId)
  const frameRef = useRef<HTMLIFrameElement>(null)

  const track = tracks.find((candidate) => candidate.id === selectedId) ?? null
  const trackIndex = track ? tracks.indexOf(track) : -1
  const logical = SCREEN_RATIOS[settings.ratio]

  const properties = useMemo<PreviewProperties | null>(() => {
    if (!track) return null

    const cover = effective(track.cover)

    return {
      style: settings.style,
      ratio: settings.ratio,
      width: logical.width,
      height: logical.height,
      bandCount: STYLE_BAND_COUNTS[settings.style],
      fps: settings.fps,
      title: effective(track.title) || DEFAULT_TITLE,
      artist: effective(track.artist) || DEFAULT_ARTIST,
      trackIndex,
      cover: STYLE_USES_COVER[settings.style] ? (cover?.url ?? null) : null,
      colors: trackColors(track),
    }
  }, [track, trackIndex, settings.style, settings.ratio, settings.fps, logical])

  const generation = usePreview(frameRef, properties)

  const columnStyle = {
    '--preview-edge': `${PREVIEW_EDGE}px`,
    '--preview-aspect': `${logical.width} / ${logical.height}`,
    '--preview-width': `${Math.round(Math.min(PREVIEW_EDGE, (PREVIEW_EDGE * logical.width) / logical.height))}px`,
  } as CSSProperties

  return (
    <aside className="preview-column" aria-label="미리보기" style={columnStyle}>
      <div className="preview-stage">
        {properties ? (
          <div className="preview-screen">
            <iframe
              key={generation}
              ref={frameRef}
              className="preview-frame"
              title="곡 미리보기"
              scrolling="no"
              src={`/templates/${properties.style}.html`}
            />
          </div>
        ) : (
          <p className="preview-empty">
            링크 칸에 영상 링크를 붙여 넣거나 오디오 파일을 끌어다 놓으면 여기서 미리 볼 수 있어요
          </p>
        )}
      </div>
    </aside>
  )
}
