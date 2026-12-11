import type { RenderSettings } from '@playlister/templates/shared/constants.ts'

import type { OriginKey } from './state.ts'
import type { Cover, Track } from './track.ts'

export const STATE_STORAGE_KEY = 'playlister/state'

const FILE_DATABASE_NAME = 'playlister'
const FILE_STORE_NAME = 'files'
const RESUME_LOCK_NAME = 'playlister/resume'

export type StorageArea = 'localStorage' | 'sessionStorage'

export interface Status {
  message: string
  isError: boolean
}

export interface PersistedState {
  settings: RenderSettings
  tracks: Track[]
  nextId: number
  selectedId?: string | null
  pendingIdsByOrigin?: Record<OriginKey, string[]>
  status?: Status | null
}

let fileDatabase: Promise<IDBDatabase> | null = null
let resumeLock: Promise<boolean> | null = null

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
    JSON.stringify({
      settings: state.settings,
      tracks,
      nextId: state.nextId,
      selectedId: state.selectedId,
      pendingIdsByOrigin: state.pendingIdsByOrigin,
      status: state.status,
    }),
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

function openFileDatabase(): Promise<IDBDatabase> {
  fileDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(FILE_DATABASE_NAME, 1)

    request.onupgradeneeded = () => request.result.createObjectStore(FILE_STORE_NAME)
    request.onsuccess = () => {
      const database = request.result

      database.onversionchange = () => {
        database.close()
        fileDatabase = null
      }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => {
    fileDatabase = null
    throw error
  })

  return fileDatabase
}

async function requestFiles(
  mode: IDBTransactionMode,
  run: (files: IDBObjectStore) => IDBRequest,
): Promise<unknown> {
  const database = await openFileDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(FILE_STORE_NAME, mode)
    const request = run(transaction.objectStore(FILE_STORE_NAME))

    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? request.error)
    transaction.onerror = () => reject(request.error)
  })
}

export function acquireResumeLock(): Promise<boolean> {
  resumeLock ??= new Promise((resolve) => {
    if (!navigator.locks) {
      resolve(true)
      return
    }

    navigator.locks
      .request(RESUME_LOCK_NAME, { ifAvailable: true }, (lock) => {
        resolve(lock !== null)

        return lock ? new Promise<never>(() => {}) : undefined
      })
      .catch(() => resolve(true))
  })

  return resumeLock
}

export async function readFile(key: string): Promise<File | null> {
  try {
    const file = await requestFiles('readonly', (files) => files.get(key))

    return file instanceof File ? file : null
  } catch {
    return null
  }
}

export async function writeFile(key: string, file: File | null): Promise<void> {
  try {
    await requestFiles('readwrite', (files) =>
      file === null ? files.delete(key) : files.put(file, key),
    )
  } catch {
    return
  }
}
