import type { Api } from '../lib/api.ts'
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

export const SOURCE_MESSAGES = {
  link: '링크 정보를 읽지 못했어요. 로그인이 필요한 사이트면 영상을 만들 때 로그인 창이 열려요.',
  file: '파일을 읽지 못했어요. 오디오나 비디오 파일인지 확인해 주세요.',
  cover: '커버 이미지를 읽지 못했어요. PNG, JPEG, WebP 파일로 다시 올려 주세요.',
} as const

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
  forget: (trackId: string) => void
  isPending: (trackId: string) => boolean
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
    placeholder: TrackSource,
    fetchDefaults: () => Promise<unknown>,
    failure: string,
  ): Promise<void> {
    const isCurrent = start('source', trackId)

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

  async function resolveCover(trackId: string, file: File): Promise<void> {
    const isCurrent = start('cover', trackId)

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

  function forget(trackId: string): void {
    Object.values(tokens).forEach((tokensByTrack) => tokensByTrack.delete(trackId))

    const removed = Object.values(pending).map((pendingIds) => pendingIds.delete(trackId))

    if (removed.includes(true)) onPendingChange()
  }

  return {
    resolveLink: (trackId, link) =>
      resolveSource(
        trackId,
        { kind: 'link', url: link },
        () => api.linkDefaults(link),
        SOURCE_MESSAGES.link,
      ),
    resolveFile: (trackId, file) =>
      resolveSource(
        trackId,
        { kind: 'file', name: file.name },
        () => api.fileDefaults(file),
        SOURCE_MESSAGES.file,
      ),
    resolveCover,
    forget,
    isPending: (trackId) => Object.values(pending).some((pendingIds) => pendingIds.has(trackId)),
  }
}
