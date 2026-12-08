import type { RenderSettings } from '@playlister/templates/shared/constants.ts'

import type { Cover, Track } from './track.ts'

export const STATE_STORAGE_KEY = 'playlister/state'

export type StorageArea = 'localStorage' | 'sessionStorage'

export interface PersistedState {
  settings: RenderSettings
  tracks: Track[]
  nextId: number
}

export function readStorage(area: StorageArea, key: string): string | null {
  try {
    return window[area].getItem(key)
  } catch {
    return null
  }
}

export function writeStorage(area: StorageArea, key: string, value: string | null): void {
  try {
    if (value === null) window[area].removeItem(key)
    else window[area].setItem(key, value)
  } catch {
    return
  }
}

function withoutCoverBlob(cover: Cover | null): Cover | null {
  if (!cover) return null

  const rest = { ...cover }
  delete rest.data_uri

  return rest
}

export function save(state: PersistedState): void {
  const tracks = state.tracks.map((track) => ({
    ...track,
    cover: {
      value: withoutCoverBlob(track.cover.value),
      default: withoutCoverBlob(track.cover.default),
    },
  }))

  writeStorage(
    'localStorage',
    STATE_STORAGE_KEY,
    JSON.stringify({ settings: state.settings, tracks, nextId: state.nextId }),
  )
}

export function load(): PersistedState | null {
  const raw = readStorage('localStorage', STATE_STORAGE_KEY)

  if (!raw) return null

  try {
    return JSON.parse(raw) as PersistedState
  } catch {
    return null
  }
}
