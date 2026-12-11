import type { Api } from '../lib/api.ts'
import { messages } from '../lib/i18n.ts'
import { readFile, writeFile } from '../lib/persistence.ts'
import {
  DEPENDENTS,
  coverIdentity,
  invalidate,
  setCover,
  setSource,
  type OriginKey,
} from '../lib/state.ts'
import {
  TRACK_KEYS,
  effective,
  type Cover,
  type Field,
  type Source,
  type Track,
  type TrackKey,
} from '../lib/track.ts'

export const SOURCE_MESSAGES = messages.source

export interface TrackSource extends Source {
  kind?: 'link' | 'file'
  url?: string
  name?: string
  path?: string | null
}

export interface SourcesOptions {
  api: Pick<Api, 'linkDefaults' | 'fileDefaults' | 'coverDefaults'>
  read: (trackId: string) => Track | null
  write: (track: Track) => void
  onPendingChange: () => void
  onFailure: (message: string) => void
}

export interface Sources {
  resolveLink: (trackId: string, link: string) => Promise<void>
  resolveFile: (trackId: string, file: File) => Promise<void>
  resolveCover: (trackId: string, file: File) => Promise<void>
  resume: (trackId: string, own: OriginKey) => Promise<boolean>
  forget: (trackId: string) => void
  isPending: (trackId: string) => boolean
  pendingIds: (own: OriginKey) => string[]
}

const DERIVED_KEYS: Record<OriginKey, readonly TrackKey[]> = {
  source: TRACK_KEYS,
  cover: ['cover', ...DEPENDENTS.cover],
}

function merge(latest: Track, draft: Track, own: OriginKey): Track {
  const fields = TRACK_KEYS.map((key): [TrackKey, Field<unknown>] => [
    key,
    {
      value: key === own ? draft[key].value : latest[key].value,
      default: DERIVED_KEYS[own].includes(key) ? draft[key].default : latest[key].default,
    },
  ])

  return { id: latest.id, ...Object.fromEntries(fields) } as Track
}

function fileKey(trackId: string, own: OriginKey): string {
  return `${trackId}/${own}`
}

export function createSources({
  api,
  read,
  write,
  onPendingChange,
  onFailure,
}: SourcesOptions): Sources {
  const tokens: Record<OriginKey, Map<string, number>> = { source: new Map(), cover: new Map() }
  const pending: Record<OriginKey, Set<string>> = { source: new Set(), cover: new Set() }

  function nextToken(own: OriginKey, trackId: string): () => boolean {
    const token = (tokens[own].get(trackId) ?? 0) + 1

    tokens[own].set(trackId, token)

    return () => tokens[own].get(trackId) === token
  }

  function start(own: OriginKey, trackId: string): () => boolean {
    const isCurrent = nextToken(own, trackId)

    pending[own].add(trackId)
    onPendingChange()

    return isCurrent
  }

  function finish(own: OriginKey, trackId: string, isCurrent: () => boolean): void {
    if (!isCurrent()) return

    pending[own].delete(trackId)
    void writeFile(fileKey(trackId, own), null)
    onPendingChange()
  }

  async function apply(
    trackId: string,
    isCurrent: () => boolean,
    own: OriginKey,
    step: (draft: Track) => Promise<void>,
  ): Promise<void> {
    const latest = read(trackId)

    if (!latest) return

    const draft = structuredClone(latest)
    await step(draft)

    const current = read(trackId)

    if (!current || !isCurrent()) return

    const merged = merge(current, draft, own)

    if (coverIdentity(effective(merged.cover)) === coverIdentity(effective(draft.cover))) {
      write(merged)
      return
    }

    const rederived = structuredClone(merged)
    await invalidate(rederived, 'cover')

    const settled = read(trackId)

    if (settled && isCurrent()) write(merge(settled, rederived, own))
  }

  async function resolveSource(
    trackId: string,
    isCurrent: () => boolean,
    placeholder: TrackSource,
    fetchDefaults: () => Promise<unknown>,
    failure: string,
  ): Promise<void> {
    await apply(trackId, isCurrent, 'source', (draft) => setSource(draft, placeholder))

    try {
      const resolved = (await fetchDefaults()) as TrackSource | null

      if (isCurrent()) {
        await apply(trackId, isCurrent, 'source', (draft) =>
          setSource(draft, { ...resolved, ...placeholder }),
        )
      }
    } catch {
      if (isCurrent()) onFailure(failure)
    }

    finish('source', trackId, isCurrent)
  }

  function resolveLink(trackId: string, link: string): Promise<void> {
    return resolveSource(
      trackId,
      start('source', trackId),
      { kind: 'link', url: link },
      () => api.linkDefaults(link),
      SOURCE_MESSAGES.link,
    )
  }

  function resolveFileSource(trackId: string, isCurrent: () => boolean, file: File): Promise<void> {
    return resolveSource(
      trackId,
      isCurrent,
      { kind: 'file', name: file.name },
      () => api.fileDefaults(file),
      SOURCE_MESSAGES.file,
    )
  }

  async function ingestCover(trackId: string, isCurrent: () => boolean, file: File): Promise<void> {
    try {
      const ingested = (await api.coverDefaults(file)) as Cover | null

      if (isCurrent()) {
        await apply(trackId, isCurrent, 'cover', (draft) => setCover(draft, ingested))
      }
    } catch {
      if (isCurrent()) onFailure(SOURCE_MESSAGES.cover)
    }

    finish('cover', trackId, isCurrent)
  }

  async function resume(trackId: string, own: OriginKey): Promise<boolean> {
    const track = read(trackId)

    if (!track) return false

    const source = effective(track.source) as TrackSource | null

    if (own === 'source' && source?.kind === 'link' && source.url) {
      await resolveLink(trackId, source.url)
      return true
    }

    const isCurrent = start(own, trackId)
    const file = await readFile(fileKey(trackId, own))

    if (!isCurrent()) return true

    if (!file) {
      finish(own, trackId, isCurrent)
      return false
    }

    if (own === 'source') await resolveFileSource(trackId, isCurrent, file)
    else await ingestCover(trackId, isCurrent, file)

    return true
  }

  function forget(trackId: string): void {
    Object.values(tokens).forEach((tokensByTrack) => tokensByTrack.delete(trackId))
    Object.keys(pending).forEach((own) => void writeFile(fileKey(trackId, own as OriginKey), null))

    const removed = Object.values(pending).map((pendingIds) => pendingIds.delete(trackId))

    if (removed.includes(true)) onPendingChange()
  }

  return {
    resolveLink,
    resolveFile: async (trackId, file) => {
      const isCurrent = start('source', trackId)

      await writeFile(fileKey(trackId, 'source'), file)

      return resolveFileSource(trackId, isCurrent, file)
    },
    resolveCover: async (trackId, file) => {
      const isCurrent = start('cover', trackId)

      await writeFile(fileKey(trackId, 'cover'), file)

      return ingestCover(trackId, isCurrent, file)
    },
    resume,
    forget,
    isPending: (trackId) => Object.values(pending).some((pendingIds) => pendingIds.has(trackId)),
    pendingIds: (own) => [...pending[own]],
  }
}
