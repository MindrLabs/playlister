import type { RenderContext } from './common.ts'
import { clamp } from './shared/math.ts'

export { clamp }

export function byId<T extends Element = HTMLElement>(id: string): T {
  const element: Element | null = document.getElementById(id)

  if (!element) throw new Error(`missing element #${id}`)

  return element as T
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')

  if (!context) throw new Error('2d canvas context unavailable')

  return context
}

export function readToken(style: CSSStyleDeclaration, name: string): string {
  return style.getPropertyValue(name).trim()
}

export function readLength(style: CSSStyleDeclaration, name: string): number {
  return parseFloat(style.getPropertyValue(name)) || 0
}

export function readColors<Token extends string>(
  probe: HTMLElement,
  tokens: readonly Token[],
): Record<Token, string> {
  const colors = {} as Record<Token, string>

  for (const token of tokens) {
    probe.style.color = `var(--${token})`
    colors[token] = getComputedStyle(probe).color
  }

  probe.style.color = ''

  return colors
}

export function readOnStyleChange<Value>(element: HTMLElement, read: () => Value): () => Value {
  let styleKey: string | null = null
  let value: Value

  return () => {
    if (element.style.cssText !== styleKey) {
      styleKey = element.style.cssText
      value = read()
    }

    return value
  }
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = String(Math.floor(whole / 60)).padStart(2, '0')

  return `${minutes}:${String(whole % 60).padStart(2, '0')}`
}

export async function loadCover(image: HTMLImageElement, source?: string | null): Promise<boolean> {
  if (!source) return false

  image.src = source

  try {
    await image.decode()
  } catch {
    image.removeAttribute('src')

    return false
  }

  return true
}

export function shrinkFont(
  element: HTMLElement,
  minimumSize: number,
  step: number,
  overflows: () => boolean,
): void {
  let size = parseFloat(getComputedStyle(element).fontSize)

  while (size > minimumSize && overflows()) {
    size -= step
    element.style.fontSize = `${size}px`
  }
}

export function smoothstep(value: number): number {
  return value * value * (3 - 2 * value)
}

export function hash(seed: number): number {
  const noise = Math.sin(seed) * 43758.5453

  return noise - Math.floor(noise)
}

export function loopedSpeed(
  speed: number,
  { isEngineDriven, duration }: Pick<RenderContext, 'isEngineDriven' | 'duration'>,
): number {
  if (isEngineDriven) return speed

  const turnsPerLoop = Math.max(1, Math.round((speed * duration) / (2 * Math.PI)))

  return (turnsPerLoop * 2 * Math.PI) / duration
}

export function resampleBands(levels: readonly number[], count: number): number[] {
  if (levels.length === count) return [...levels]

  if (levels.length === 0) return new Array(count).fill(0)

  if (count < levels.length) {
    const width = levels.length / count

    return Array.from({ length: count }, (_, band) => {
      const start = band * width
      const end = start + width
      let total = 0

      for (let source = Math.floor(start); source < Math.ceil(end); source++) {
        const overlap = Math.min(end, source + 1) - Math.max(start, source)

        total += (levels[source] || 0) * overlap
      }

      return total / width
    })
  }

  return Array.from({ length: count }, (_, band) => {
    const position = count > 1 ? (band / (count - 1)) * (levels.length - 1) : 0
    const lower = Math.floor(position)
    const upper = Math.min(levels.length - 1, lower + 1)
    const fraction = position - lower

    return (levels[lower] || 0) * (1 - fraction) + (levels[upper] || 0) * fraction
  })
}

export function normalizedBands(levels: readonly number[] | null, count: number): number[] {
  if (!levels) return new Array<number>(count).fill(0)

  return resampleBands(levels, count).map((level) => clamp(level, 0, 1))
}
