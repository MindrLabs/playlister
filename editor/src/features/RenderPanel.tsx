import type { MouseEvent } from 'react'

import { Button, buttonClasses } from '../components/Button.tsx'
import { classes } from '../components/classes.ts'
import { messages } from '../lib/i18n.ts'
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
                {messages.renderActions.cancel}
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
                {messages.renderActions.resume}
              </Button>
              <Button variant="outline" onClick={() => void cancel()}>
                {messages.renderActions.cancel}
              </Button>
            </div>
          </>
        )
      case 'done': {
        const outputUrl = view.output.url || null

        return (
          <>
            <p className="render-message">{RENDER_MESSAGES.done}</p>
            <div className="render-actions">
              {outputUrl && (
                <a
                  className={buttonClasses('primary')}
                  href={outputUrl}
                  download={outputFileName(view.output)}
                  onClick={(event) => saveCrossOrigin(event, outputFileName(view.output))}
                >
                  {messages.renderActions.download}
                </a>
              )}
              <Button variant="outline" onClick={close}>
                {messages.renderActions.close}
              </Button>
            </div>
            {outputUrl && <video className="render-video" controls src={outputUrl} />}
          </>
        )
      }
      default:
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES[view.kind]}</p>
            <div className="render-actions">
              <Button variant="outline" onClick={close}>
                {messages.renderActions.close}
              </Button>
            </div>
          </>
        )
    }
  }

  return (
    <section
      className={classes('render-panel', tone && `is-${tone}`)}
      aria-live="polite"
      hidden={view.kind === 'hidden'}
    >
      {content()}
    </section>
  )
}
