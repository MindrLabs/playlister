import { describe, expect, it } from 'vitest'
import { toChannels, toHex } from './hex.ts'

describe('hex', () => {
  it('converts hex to channels', () => {
    expect(toChannels('#007ffb')).toEqual([0, 127, 251])
  })

  it('converts channels to hex with clamping and rounding', () => {
    expect(toHex([0, 127, 251])).toBe('#007ffb')
    expect(toHex([-5, 255.4, 300])).toBe('#00ffff')
  })
})
