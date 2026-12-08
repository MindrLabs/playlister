import type { ColorRole } from '@playlister/templates/shared/constants.ts'

export type Colors = Partial<Record<ColorRole, string | null>>

export interface Cover {
  path?: string | null
  url?: string
  data_uri?: string
  colors?: Colors | null
}

export interface Source {
  title?: string | null
  artist?: string | null
  cover?: Cover | null
  colors?: Colors | null
}

export interface Field<T> {
  value: T | null
  default: T | null
}

export interface Track {
  id: string
  source: Field<Source>
  title: Field<string>
  artist: Field<string>
  cover: Field<Cover>
  primary_color: Field<string>
  secondary_color: Field<string>
  accent_color: Field<string>
  text_color: Field<string>
}

export type TrackKey = Exclude<keyof Track, 'id'>

export const COLOR_KEYS = [
  'primary_color',
  'secondary_color',
  'accent_color',
  'text_color',
] as const

export type ColorKey = (typeof COLOR_KEYS)[number]

export const COLOR_KEY_ROLES: Readonly<Record<ColorKey, ColorRole>> = {
  primary_color: 'primary',
  secondary_color: 'secondary',
  accent_color: 'accent',
  text_color: 'text',
}

export const TRACK_KEYS: readonly TrackKey[] = ['source', 'title', 'artist', 'cover', ...COLOR_KEYS]

export function field<T>(value?: T | null, initial?: T | null): Field<T> {
  return { value: value ?? null, default: initial ?? null }
}

export function effective<T>(trackField: Field<T>): T | null {
  return trackField.value ?? trackField.default
}

export function isOverridden<T>(trackField: Field<T>): boolean {
  return trackField.value !== null
}

export function createTrack(id: string): Track {
  return {
    id,
    source: field(),
    title: field(),
    artist: field(),
    cover: field(),
    primary_color: field(),
    secondary_color: field(),
    accent_color: field(),
    text_color: field(),
  }
}
