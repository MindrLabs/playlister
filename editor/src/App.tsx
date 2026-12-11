import { useEffect, useRef } from 'react'

import {
  RESOLUTIONS,
  SCREEN_RATIOS,
  type RatioKey,
} from '@playlister/templates/shared/constants.ts'
import { capitalize } from '@playlister/templates/shared/text.ts'

import { Button } from './components/Button.tsx'
import { classes } from './components/classes.ts'
import { Dropdown } from './components/Dropdown.tsx'
import { Segments } from './components/Segments.tsx'
import { AddTrack } from './features/AddTrack.tsx'
import { Preview } from './features/Preview.tsx'
import { RenderPanel } from './features/RenderPanel.tsx'
import { isRenderBusy, useRender, type RenderController } from './features/useRender.ts'
import { TrackList } from './features/TrackList.tsx'
import type { Api } from './lib/api.ts'
import { messages } from './lib/i18n.ts'
import { acquireResumeLock } from './lib/persistence.ts'
import { StoreContext, storeFor, useStore } from './store/useStore.ts'

const HEADER_HEIGHT_PROPERTY = '--header-height'

const RATIO_OPTIONS = (Object.keys(SCREEN_RATIOS) as RatioKey[]).map((ratio) => ({
  value: ratio,
  label: ratio,
}))

function resolutionOptions(ratio: RatioKey) {
  return RESOLUTIONS[ratio].map(([width, height]) => ({
    value: `${width}x${height}`,
    label: `${Math.min(width, height)}p`,
  }))
}

function useHeaderHeight() {
  const headerRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const header = headerRef.current

    if (!header) return

    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      root.style.setProperty(HEADER_HEIGHT_PROPERTY, `${header.offsetHeight}px`)
    })

    observer.observe(header)

    return () => {
      observer.disconnect()
      root.style.removeProperty(HEADER_HEIGHT_PROPERTY)
    }
  }, [])

  return headerRef
}

interface HeaderProps {
  start: RenderController['start']
  isRenderPanelVisible: boolean
}

function Header({ start, isRenderPanelVisible }: HeaderProps) {
  const headerRef = useHeaderHeight()
  const settings = useStore((state) => state.settings)
  const styles = useStore((state) => state.styles)
  const fpsOptions = useStore((state) => state.fpsOptions)
  const busy = useStore((state) => state.busy)
  const hasTracks = useStore((state) => state.tracks.length > 0)
  const setStyle = useStore((state) => state.setStyle)
  const setRatio = useStore((state) => state.setRatio)
  const setResolution = useStore((state) => state.setResolution)
  const setFps = useStore((state) => state.setFps)
  const requestRender = useStore((state) => state.requestRender)

  return (
    <header ref={headerRef} className="app-header">
      <div className="wrap">
        <span className="brand">Playlister</span>
        <div className="header-settings">
          <Dropdown
            label={messages.header.style}
            options={styles.map((style) => ({ value: style, label: capitalize(style) }))}
            selected={settings.style}
            onPick={setStyle}
            disabled={busy}
          />
          <Segments
            label={messages.header.ratio}
            options={RATIO_OPTIONS}
            selected={settings.ratio}
            onPick={setRatio}
            disabled={busy}
          />
          <Segments
            label={messages.header.resolution}
            options={resolutionOptions(settings.ratio)}
            selected={`${settings.width}x${settings.height}`}
            onPick={(resolution) => {
              const [width, height] = resolution.split('x').map(Number)
              setResolution(width, height)
            }}
            disabled={busy}
          />
          <Segments
            label={messages.header.fps}
            options={fpsOptions.map((fps) => ({ value: fps, label: `${fps}fps` }))}
            selected={settings.fps}
            onPick={setFps}
            disabled={busy}
          />
        </div>
        <Button
          variant={isRenderPanelVisible ? 'inverse' : 'primary'}
          className="header-action"
          disabled={busy || !hasTracks}
          onClick={() => requestRender(start)}
        >
          {busy ? messages.header.rendering : messages.header.render}
        </Button>
      </div>
    </header>
  )
}

function StatusLine() {
  const status = useStore((state) => state.status)

  return (
    <p className={classes('status', status?.isError && 'is-error')} role="status" hidden={!status}>
      {status?.message ?? ''}
    </p>
  )
}

export function App({ api }: { api: Api }) {
  const store = storeFor(api)
  const render = useRender({ api })
  const { view, reattach } = render
  const busy = isRenderBusy(view)

  useEffect(() => {
    void store.getState().adoptWorkflowSchema()
  }, [store])

  useEffect(() => {
    void acquireResumeLock().then((owns) => {
      if (owns) void reattach()
    })
  }, [reattach])

  useEffect(() => {
    store.getState().setBusy(busy)
  }, [store, busy])

  return (
    <StoreContext.Provider value={store}>
      <Header start={render.start} isRenderPanelVisible={view.kind !== 'hidden'} />
      <main className="wrap app-main">
        <div className="track-column">
          <RenderPanel render={render} />
          <TrackList />
          <AddTrack />
          <StatusLine />
        </div>
        <Preview />
      </main>
    </StoreContext.Provider>
  )
}
