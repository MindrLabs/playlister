import styleBandCounts from './style-band-counts.json' with { type: 'json' }

export const SCREEN_RATIOS = {
  '16:9': { width: 1280, height: 720 },
  '4:3': { width: 960, height: 720 },
  '1:1': { width: 720, height: 720 },
  '3:4': { width: 720, height: 960 },
  '9:16': { width: 720, height: 1280 },
} as const

export type RatioKey = keyof typeof SCREEN_RATIOS

export const RESOLUTIONS: Readonly<Record<RatioKey, readonly (readonly [number, number])[]>> = {
  '16:9': [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
  ],
  '4:3': [
    [960, 720],
    [1440, 1080],
    [1920, 1440],
  ],
  '1:1': [
    [720, 720],
    [1080, 1080],
    [1440, 1440],
  ],
  '3:4': [
    [720, 960],
    [1080, 1440],
    [1440, 1920],
  ],
  '9:16': [
    [720, 1280],
    [1080, 1920],
    [1440, 2560],
  ],
}

export const STYLE_BAND_COUNTS: Readonly<typeof styleBandCounts> = styleBandCounts

export type StyleKey = keyof typeof STYLE_BAND_COUNTS

export type ColorRole = 'primary' | 'secondary' | 'accent' | 'text'

const ALL_COLOR_ROLES: readonly ColorRole[] = ['primary', 'secondary', 'accent', 'text']

export const STYLE_COLOR_ROLES: Readonly<Record<StyleKey, readonly ColorRole[]>> = {
  orbital: ALL_COLOR_ROLES,
  rippled: ALL_COLOR_ROLES,
  angular: ALL_COLOR_ROLES,
  receding: ['primary', 'secondary', 'text'],
  veiled: ALL_COLOR_ROLES,
  dappled: ALL_COLOR_ROLES,
  wobbly: ALL_COLOR_ROLES,
}

export const STYLE_USES_COVER: Readonly<Record<StyleKey, boolean>> = {
  orbital: true,
  rippled: false,
  angular: false,
  receding: false,
  veiled: false,
  dappled: true,
  wobbly: true,
}

export const DEFAULT_TITLE = 'Untitled'

export const DEFAULT_ARTIST = 'Unknown Artist'

export const DEFAULT_TRACK_COLORS: Readonly<Record<ColorRole, string>> = {
  primary: '#ffffff',
  secondary: '#f4f5f7',
  accent: '#005bff',
  text: '#1b1b1b',
}

export interface RenderSettings {
  style: StyleKey
  ratio: RatioKey
  width: number
  height: number
  fps: number
}

export const DEFAULT_RENDER_SETTINGS: Readonly<RenderSettings> = {
  style: 'orbital',
  ratio: '16:9',
  width: 1280,
  height: 720,
  fps: 30,
}
