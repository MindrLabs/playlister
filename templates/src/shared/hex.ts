import { clamp } from './math.ts'

export type Channels = [number, number, number]

export function toHex(channels: readonly number[]): string {
  return (
    '#' +
    channels.map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')).join('')
  )
}

export function toChannels(hex: string): Channels {
  const [red, green, blue] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))

  return [red, green, blue]
}
