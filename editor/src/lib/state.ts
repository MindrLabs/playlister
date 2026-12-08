import { extractPalette } from '@playlister/templates/shared/palette.ts'

import {
  COLOR_KEY_ROLES,
  COLOR_KEYS,
  effective,
  type ColorKey,
  type Cover,
  type Field,
  type Source,
  type Track,
  type TrackKey,
} from './track.ts'

export type OriginKey = 'source' | 'cover'

type Origin = Source | Cover
type DependentKey = Exclude<TrackKey, 'source'>
type FieldValue<K extends TrackKey> = Track[K] extends Field<infer T> ? T : never
type Derive<K extends DependentKey> = (origin: Origin | null) => FieldValue<K> | null

export const DEPENDENTS: Record<OriginKey, readonly DependentKey[]> = {
  source: ['title', 'artist', 'cover'],
  cover: COLOR_KEYS,
}

const ORIGINS: Record<OriginKey, (track: Track) => Promise<Origin | null>> = {
  source: async (track) => effective(track.source),
  cover: async (track) => {
    const cover = effective(track.cover)

    if (cover && !cover.colors) {
      cover.colors = await extractPalette(cover.data_uri || cover.url || '')
    }

    return cover
  },
}

const DERIVE_COLORS = Object.fromEntries(
  COLOR_KEYS.map((key) => [
    key,
    (origin: Origin | null) => origin?.colors?.[COLOR_KEY_ROLES[key]] ?? null,
  ]),
) as { [K in ColorKey]: Derive<K> }

const DERIVE: { [K in DependentKey]: Derive<K> } = {
  title: (origin) => (origin && 'title' in origin ? (origin.title ?? null) : null),
  artist: (origin) => (origin && 'artist' in origin ? (origin.artist ?? null) : null),
  cover: (origin) => (origin && 'cover' in origin ? (origin.cover ?? null) : null),
  ...DERIVE_COLORS,
}

export function coverIdentity(cover: Cover | null): string | null {
  return cover?.path ?? null
}

function identify(key: DependentKey, value: unknown): unknown {
  if (key === 'cover') return coverIdentity(value as Cover | null)

  return value ?? null
}

function applyDerived<K extends DependentKey>(track: Track, key: K, origin: Origin | null): void {
  const derived: FieldValue<K> | null = DERIVE[key](origin)

  ;(track[key] as Field<FieldValue<K>>).default = derived
}

export async function invalidate(track: Track, originKey: TrackKey): Promise<void> {
  if (originKey !== 'source' && originKey !== 'cover') return

  const origin = await ORIGINS[originKey](track)

  for (const key of DEPENDENTS[originKey]) {
    const before = identify(key, effective<unknown>(track[key]))

    applyDerived(track, key, origin)

    if (identify(key, effective<unknown>(track[key])) !== before) {
      await invalidate(track, key)
    }
  }
}

export async function revert(track: Track, key: TrackKey): Promise<void> {
  track[key].value = null
  await invalidate(track, key)
}

export async function setCover(track: Track, ingested: Cover | null): Promise<void> {
  track.cover.value = ingested
  await invalidate(track, 'cover')
}

export async function setSource(track: Track, resolved: Source | null): Promise<void> {
  track.source.value = resolved
  await invalidate(track, 'source')
}
