import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RENDER_SETTINGS,
  DEFAULT_TRACK_COLORS,
  RESOLUTIONS,
  SCREEN_RATIOS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
  STYLE_USES_COVER,
} from './constants.ts'
import { PREVIEW_MESSAGES } from './preview-protocol.ts'

describe('constants', () => {
  it('defines screen ratios', () => {
    expect(SCREEN_RATIOS).toEqual({
      '16:9': { width: 1280, height: 720 },
      '4:3': { width: 960, height: 720 },
      '1:1': { width: 720, height: 720 },
      '3:4': { width: 720, height: 960 },
      '9:16': { width: 720, height: 1280 },
    })
  })

  it('defines resolutions per ratio', () => {
    expect(RESOLUTIONS).toEqual({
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
    })
  })

  it('defines band counts', () => {
    expect(STYLE_BAND_COUNTS).toEqual({
      orbital: 32,
      rippled: 3,
      angular: 24,
      receding: 3,
      veiled: 24,
      dappled: 32,
      wobbly: 24,
    })
  })

  it('defines color roles', () => {
    const roles = ['primary', 'secondary', 'accent', 'text']

    expect(STYLE_COLOR_ROLES).toEqual({
      orbital: roles,
      rippled: roles,
      angular: roles,
      receding: ['primary', 'secondary', 'text'],
      veiled: roles,
      dappled: roles,
      wobbly: roles,
    })
  })

  it('defines cover usage', () => {
    expect(STYLE_USES_COVER).toEqual({
      orbital: true,
      rippled: false,
      angular: false,
      receding: false,
      veiled: false,
      dappled: true,
      wobbly: true,
    })
  })

  it('defines default track colors', () => {
    expect(DEFAULT_TRACK_COLORS).toEqual({
      primary: '#ffffff',
      secondary: '#f4f5f7',
      accent: '#005bff',
      text: '#1b1b1b',
    })
  })

  it('defines default render settings', () => {
    expect(DEFAULT_RENDER_SETTINGS).toEqual({
      style: 'orbital',
      ratio: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
    })
  })

  it('defines preview messages', () => {
    expect(PREVIEW_MESSAGES).toEqual({
      ready: 'preview-ready',
      properties: 'preview-properties',
      colors: 'preview-colors',
    })
  })
})
