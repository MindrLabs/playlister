import { createContext, useContext } from 'react'
import { createStore, useStore as useBoundStore, type StoreApi } from 'zustand'

import type { ColorRoles } from '@playlister/templates/common'
import {
  DEFAULT_RENDER_SETTINGS,
  DEFAULT_TRACK_COLORS,
  RESOLUTIONS,
  STYLE_BAND_COUNTS,
  STYLE_USES_COVER,
  type RatioKey,
  type RenderSettings,
  type StyleKey,
} from '@playlister/templates/shared/constants.ts'

import { createSources, type TrackSource } from '../features/sources.ts'
import { RENDER_WORKFLOW_ID, type Api } from '../lib/api.ts'
import { messages } from '../lib/i18n.ts'
import {
  acquireResumeLock,
  load,
  save,
  type PersistedState,
  type Status,
} from '../lib/persistence.ts'
import type { OriginKey } from '../lib/state.ts'
import {
  COLOR_KEY_ROLES,
  COLOR_KEYS,
  createTrack,
  effective,
  type ColorKey,
  type Track,
} from '../lib/track.ts'

const FALLBACK_FPS: readonly number[] = [24, 30, 60]
const LINK_PATTERN = /^https?:\/\/\S+$/i
const MEDIA_TYPE_PATTERN = /^(audio|video)\//
const TRACK_ID_PATTERN = /^t(\d+)$/

const ORIGIN_KEYS: readonly OriginKey[] = ['source', 'cover']

export const STATUS_MESSAGES = messages.status

const LOST_MESSAGES: Record<OriginKey, string> = {
  source: STATUS_MESSAGES.lostFile,
  cover: STATUS_MESSAGES.lostCover,
}

export type TextKey = 'title' | 'artist'

export interface RenderTrackInput {
  url: string | null
  audio_path: string | null
  cover_image: string | null
  title: string
  artist: string
  colors: ColorRoles
}

export interface RenderInput {
  style: StyleKey
  fps: number
  width: number
  height: number
  tracks: RenderTrackInput[]
}

export interface AppState {
  settings: RenderSettings
  styles: StyleKey[]
  fpsOptions: number[]
  tracks: Track[]
  selectedId: string | null
  nextId: number
  busy: boolean
  pendingIds: string[]
  pendingIdsByOrigin: Record<OriginKey, string[]>
  status: Status | null
  setStyle: (style: StyleKey) => void
  setRatio: (ratio: RatioKey) => void
  setResolution: (width: number, height: number) => void
  setFps: (fps: number) => void
  setBusy: (busy: boolean) => void
  addLinks: (text: string) => boolean
  addFiles: (files: Iterable<File> | ArrayLike<File>) => void
  moveTrack: (id: string, offset: number) => boolean
  moveTrackTo: (id: string, targetId: string) => void
  removeTrack: (id: string) => void
  select: (id: string) => void
  setText: (id: string, key: TextKey, value: string) => void
  commitText: (id: string, key: TextKey, value: string) => void
  setColor: (id: string, key: ColorKey, value: string) => void
  setCoverFile: (id: string, file: File) => void
  requestRender: (start: (input: RenderInput) => unknown) => void
  buildRenderInput: () => RenderInput
  adoptWorkflowSchema: () => Promise<void>
  resumePending: () => void
}

export type AppStore = StoreApi<AppState>

function isStyle(value: unknown): value is StyleKey {
  return typeof value === 'string' && Object.hasOwn(STYLE_BAND_COUNTS, value)
}

function isRatio(value: unknown): value is RatioKey {
  return typeof value === 'string' && Object.hasOwn(RESOLUTIONS, value)
}

function matchResolution(ratio: RatioKey, width: number, height: number) {
  const options = RESOLUTIONS[ratio]
  const [matchWidth, matchHeight] =
    options.find(
      ([optionWidth, optionHeight]) => optionWidth === width && optionHeight === height,
    ) ?? options[0]

  return { width: matchWidth, height: matchHeight }
}

function restoreSettings(saved: Partial<RenderSettings> | undefined): RenderSettings {
  const style = isStyle(saved?.style) ? saved.style : DEFAULT_RENDER_SETTINGS.style
  const ratio = isRatio(saved?.ratio) ? saved.ratio : DEFAULT_RENDER_SETTINGS.ratio
  const fps =
    typeof saved?.fps === 'number' && FALLBACK_FPS.includes(saved.fps)
      ? saved.fps
      : DEFAULT_RENDER_SETTINGS.fps

  return {
    style,
    ratio,
    fps,
    ...matchResolution(ratio, Number(saved?.width), Number(saved?.height)),
  }
}

function isSavedTrack(value: unknown): value is Track {
  return typeof value === 'object' && value !== null && typeof (value as Track).id === 'string'
}

function isSavedStatus(value: unknown): value is Status {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Status).message === 'string' &&
    typeof (value as Status).isError === 'boolean'
  )
}

function nextIdAfter(tracks: readonly Track[]): number {
  const numbers = tracks.map((track) => Number(TRACK_ID_PATTERN.exec(track.id)?.[1] ?? 0))

  return Math.max(0, ...numbers) + 1
}

function restore(saved: PersistedState | null) {
  const savedTracks: unknown[] = Array.isArray(saved?.tracks) ? saved.tracks : []
  const tracks = savedTracks.filter(isSavedTrack).map((track) => ({
    ...createTrack(track.id),
    ...track,
  }))
  const savedNextId = typeof saved?.nextId === 'number' ? saved.nextId : 0
  const savedSelected = tracks.find((track) => track.id === saved?.selectedId)

  return {
    settings: restoreSettings(saved?.settings),
    tracks,
    nextId: Math.max(savedNextId, nextIdAfter(tracks)),
    selectedId: (savedSelected ?? tracks[0])?.id ?? null,
    status: isSavedStatus(saved?.status) ? saved.status : null,
  }
}

export function splitLinks(text: string): string[] {
  return text.split(/\s+/).filter((part) => part.length > 0)
}

export function isLink(text: string): boolean {
  return LINK_PATTERN.test(text)
}

function declaredOptions<T>(variable: unknown, parse: (option: string) => T): T[] | null {
  const subtype = (variable as { subtype?: unknown } | undefined)?.subtype

  if (typeof subtype !== 'string' || !subtype) return null

  return subtype.split(',').map((option) => parse(option.trim()))
}

function declaredVariables(schema: unknown): Map<unknown, unknown> {
  const input = (schema as { input?: unknown } | null)?.input
  const variables = Array.isArray(input) ? input : []

  return new Map(variables.map((variable) => [(variable as { name?: unknown })?.name, variable]))
}

export function trackColors(track: Track): ColorRoles {
  return Object.fromEntries(
    COLOR_KEYS.map((key) => {
      const role = COLOR_KEY_ROLES[key]

      return [role, effective(track[key]) || DEFAULT_TRACK_COLORS[role]]
    }),
  ) as ColorRoles
}

function renderTrackInput(track: Track, usesCover: boolean): RenderTrackInput {
  const cover = effective(track.cover)
  const source = effective(track.source) as TrackSource | null
  const isLinkSource = source?.kind === 'link'

  return {
    url: isLinkSource && source.url ? source.url : null,
    audio_path: !isLinkSource && source?.path != null ? source.path : null,
    cover_image: usesCover && cover?.path != null ? cover.path : null,
    title: effective(track.title) || '',
    artist: effective(track.artist) || '',
    colors: trackColors(track),
  }
}

export function createAppStore(api: Api): AppStore {
  const saved = load()
  const store = createStore<AppState>()((set, get) => {
    const sources = createSources({
      api,
      read: (id) => get().tracks.find((track) => track.id === id) ?? null,
      write: (next) =>
        set((state) => ({
          tracks: state.tracks.map((track) => (track.id === next.id ? next : track)),
        })),
      onPendingChange: () =>
        set((state) => ({
          pendingIds: state.tracks.map((track) => track.id).filter(sources.isPending),
          pendingIdsByOrigin: {
            source: sources.pendingIds('source'),
            cover: sources.pendingIds('cover'),
          },
        })),
      onFailure: (message) => set({ status: { message, isError: true } }),
    })

    function updateTrack(id: string, change: (track: Track) => Track) {
      set((state) => ({
        tracks: state.tracks.map((track) => (track.id === id ? change(track) : track)),
      }))
    }

    function updateSettings(change: Partial<RenderSettings>) {
      set((state) => ({ settings: { ...state.settings, ...change } }))
    }

    function appendTracks(count: number): string[] {
      const { nextId, tracks } = get()
      const added = Array.from({ length: count }, (_, offset) => createTrack(`t${nextId + offset}`))

      set({
        tracks: [...tracks, ...added],
        nextId: nextId + count,
        selectedId: added[added.length - 1].id,
        status: null,
      })

      return added.map((track) => track.id)
    }

    return {
      ...restore(saved),
      styles: Object.keys(STYLE_BAND_COUNTS) as StyleKey[],
      fpsOptions: [...FALLBACK_FPS],
      busy: false,
      pendingIds: [],
      pendingIdsByOrigin: { source: [], cover: [] },

      setStyle: (style) => updateSettings({ style }),

      setRatio: (ratio) => {
        const { width, height } = get().settings
        updateSettings({ ratio, ...matchResolution(ratio, width, height) })
      },

      setResolution: (width, height) => updateSettings({ width, height }),

      setFps: (fps) => updateSettings({ fps }),

      setBusy: (busy) => set({ busy }),

      addLinks: (text) => {
        const links = splitLinks(text)

        if (!links.length) return false

        if (!links.every(isLink)) {
          set({ status: { message: STATUS_MESSAGES.invalidLink, isError: true } })
          return false
        }

        appendTracks(links.length).forEach((id, index) => {
          void sources.resolveLink(id, links[index])
        })

        return true
      },

      addFiles: (files) => {
        const media = Array.from(files).filter(
          (file) => MEDIA_TYPE_PATTERN.test(file.type) || !file.type,
        )

        if (!media.length) return

        appendTracks(media.length).forEach((id, index) => {
          void sources.resolveFile(id, media[index])
        })
      },

      moveTrack: (id, offset) => {
        const tracks = [...get().tracks]
        const from = tracks.findIndex((track) => track.id === id)
        const to = from + offset

        if (from < 0 || to < 0 || to >= tracks.length) return false

        const [moved] = tracks.splice(from, 1)
        tracks.splice(to, 0, moved)
        set({ tracks })

        return true
      },

      moveTrackTo: (id, targetId) => {
        const { tracks, moveTrack } = get()
        const from = tracks.findIndex((track) => track.id === id)
        const to = tracks.findIndex((track) => track.id === targetId)

        if (from < 0 || to < 0) return

        moveTrack(id, to - from)
      },

      removeTrack: (id) => {
        const { tracks, selectedId } = get()
        const index = tracks.findIndex((track) => track.id === id)
        const remaining = tracks.filter((track) => track.id !== id)

        set({
          tracks: remaining,
          selectedId:
            selectedId === id
              ? (remaining[Math.min(index, remaining.length - 1)]?.id ?? null)
              : selectedId,
        })
        sources.forget(id)
      },

      select: (id) => {
        if (get().selectedId !== id) set({ selectedId: id })
      },

      setText: (id, key, value) =>
        updateTrack(id, (track) => ({ ...track, [key]: { ...track[key], value } })),

      commitText: (id, key, value) => {
        if (value.trim()) return

        updateTrack(id, (track) => ({ ...track, [key]: { ...track[key], value: null } }))
      },

      setColor: (id, key, value) => {
        updateTrack(id, (track) => ({ ...track, [key]: { ...track[key], value } }))
        get().select(id)
      },

      setCoverFile: (id, file) => {
        void sources.resolveCover(id, file)
      },

      requestRender: (start) => {
        if (get().pendingIds.length > 0) {
          set({ status: { message: STATUS_MESSAGES.pending, isError: true } })
          return
        }

        const input = get().buildRenderInput()

        if (input.tracks.some((track) => track.url === null && track.audio_path === null)) {
          set({ status: { message: STATUS_MESSAGES.missingSource, isError: true } })
          return
        }

        set({ status: null })
        start(input)
      },

      buildRenderInput: () => {
        const { settings, tracks } = get()
        const usesCover = STYLE_USES_COVER[settings.style]

        return {
          style: settings.style,
          fps: settings.fps,
          width: settings.width,
          height: settings.height,
          tracks: tracks.map((track) => renderTrackInput(track, usesCover)),
        }
      },

      adoptWorkflowSchema: async () => {
        let schema: unknown

        try {
          schema = await api.workflowSchema(RENDER_WORKFLOW_ID)
        } catch {
          return
        }

        const declared = declaredVariables(schema)
        const declaredStyles = declaredOptions(declared.get('style'), String)?.filter(isStyle)
        const declaredFps = declaredOptions(declared.get('fps'), Number)?.filter(
          (fps) => Number.isFinite(fps) && fps > 0,
        )
        const styles = declaredStyles?.length ? declaredStyles : get().styles
        const fpsOptions = declaredFps?.length ? declaredFps : get().fpsOptions
        const { style, fps } = get().settings

        set({ styles, fpsOptions })
        updateSettings({
          style: styles.includes(style) ? style : styles[0],
          fps: fpsOptions.includes(fps) ? fps : fpsOptions[0],
        })
      },

      resumePending: () => {
        void acquireResumeLock().then((owns) => {
          if (!owns) return

          ORIGIN_KEYS.forEach((own) => {
            const savedIds = saved?.pendingIdsByOrigin?.[own]

            if (!Array.isArray(savedIds)) return

            savedIds
              .filter((id) => get().tracks.some((track) => track.id === id))
              .forEach((id) => {
                void sources.resume(id, own).then((resumed) => {
                  if (resumed) return

                  set({ status: { message: LOST_MESSAGES[own], isError: true } })
                })
              })
          })
        })
      },
    }
  })

  store.subscribe((state, previous) => {
    if (
      state.settings === previous.settings &&
      state.tracks === previous.tracks &&
      state.nextId === previous.nextId &&
      state.selectedId === previous.selectedId &&
      state.pendingIdsByOrigin === previous.pendingIdsByOrigin &&
      state.status === previous.status
    ) {
      return
    }

    save({
      settings: state.settings,
      tracks: state.tracks,
      nextId: state.nextId,
      selectedId: state.selectedId,
      pendingIdsByOrigin: state.pendingIdsByOrigin,
      status: state.status,
    })
  })

  store.getState().resumePending()

  return store
}

const storesByApi = new WeakMap<Api, AppStore>()

export function storeFor(api: Api): AppStore {
  let store = storesByApi.get(api)

  if (!store) {
    store = createAppStore(api)
    storesByApi.set(api, store)
  }

  return store
}

export const StoreContext = createContext<AppStore | null>(null)

function useAppStoreApi(): AppStore {
  const store = useContext(StoreContext)

  if (!store) throw new Error('StoreContext is missing a store.')

  return store
}

export function useStore<T>(selector: (state: AppState) => T): T {
  return useBoundStore(useAppStoreApi(), selector)
}
