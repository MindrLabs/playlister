import type { MouseEvent } from 'react'

import { Button, buttonClasses } from '../components/Button.tsx'
import { classes } from '../components/classes.ts'
import { RENDER_MESSAGES, outputFileName, type RenderController } from './useRender.ts'

type Tone = 'warning' | 'danger' | 'success' | null

async function saveFile(url: string, fileName: string): Promise<void> {
  const response = await fetch(url)

  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const objectUrl = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')

  link.href = objectUrl
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(objectUrl))
}

function saveCrossOrigin(event: MouseEvent<HTMLAnchorElement>, fileName: string): void {
  const url = event.currentTarget.href

  if (new URL(url).origin === location.origin) return

  event.preventDefault()
  saveFile(url, fileName).catch(() => location.assign(url))
}

function toneOf(kind: RenderController['view']['kind']): Tone {
  if (kind === 'waiting') return 'warning'
  if (kind === 'done') return 'success'
  if (kind === 'failed' || kind === 'disconnected') return 'danger'

  return null
}

export function RenderPanel({ render }: { render: RenderController }) {
  const { view, resume, cancel, close } = render
  const tone = toneOf(view.kind)

  function content() {
    switch (view.kind) {
      case 'hidden':
        return null
      case 'running':
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES.running}</p>
            <div className="render-actions">
              <Button variant="outline" onClick={() => void cancel()}>
                취소
              </Button>
            </div>
          </>
        )
      case 'cancelling':
        return <p className="render-message">{RENDER_MESSAGES.cancelling}</p>
      case 'resuming':
        return <p className="render-message">{RENDER_MESSAGES.resuming}</p>
      case 'waiting':
        return (
          <>
            <p className="render-message">{view.message}</p>
            <div className="render-actions">
              <Button variant="primary" onClick={() => void resume()}>
                계속하기
              </Button>
              <Button variant="outline" onClick={() => void cancel()}>
                취소
              </Button>
            </div>
          </>
        )
      case 'done': {
        const outputUrl = view.output.url || null

        return (
          <>
            <p className="render-message">{RENDER_MESSAGES.done}</p>
            {outputUrl && <video className="render-video" controls src={outputUrl} />}
            <div className="render-actions">
              {outputUrl && (
                <a
                  className={buttonClasses('primary')}
                  href={outputUrl}
                  download={outputFileName(view.output)}
                  onClick={(event) => saveCrossOrigin(event, outputFileName(view.output))}
                >
                  MP4 내려받기
                </a>
              )}
              <Button variant="outline" onClick={close}>
                닫기
              </Button>
            </div>
          </>
        )
      }
      default:
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES[view.kind]}</p>
            <div className="render-actions">
              <Button variant="outline" onClick={close}>
                닫기
              </Button>
            </div>
          </>
        )
    }
  }

  return (
    <section
      className={classes(
        'render-panel',
        tone && `is-${tone}`,
        view.kind === 'running' && 'is-inline',
      )}
      aria-live="polite"
      hidden={view.kind === 'hidden'}
    >
      {content()}
    </section>
  )
}
