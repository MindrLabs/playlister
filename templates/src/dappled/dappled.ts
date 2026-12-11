import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { Renderer } from '../common.ts'
import {
  byId,
  clamp,
  context2d,
  loadCover,
  readColors,
  readLength,
  readOnStyleChange,
} from '../helpers.ts'

interface Spacing {
  dot: number
  gap: number
  heading: number
}

interface Grid {
  columns: number
  rows: number
  width: number
  height: number
  dot: number
  gap: number
}

const BAND_COUNT = STYLE_BAND_COUNTS.dappled

const PAINT_TOKENS = ['paint-1', 'paint-2', 'paint-3', 'paint-4', 'paint-5', 'paint-6'] as const
const COLOR_TOKENS = [...PAINT_TOKENS, 'surface-sunken'] as const

type ColorToken = (typeof COLOR_TOKENS)[number]
type Palette = Record<ColorToken, string>

function readSpacing(screenElement: HTMLElement): Spacing {
  const style = getComputedStyle(screenElement)

  return {
    dot: readLength(style, '--space-4'),
    gap: readLength(style, '--space-3'),
    heading: readLength(style, '--space-7'),
  }
}

function gridFor(
  layout: HTMLElement,
  heading: HTMLElement,
  meter: HTMLElement,
  progress: HTMLElement,
  spacing: Spacing,
): Grid {
  const { dot, gap } = spacing
  const width = layout.clientWidth
  const meterGap = parseFloat(getComputedStyle(meter).rowGap) || 0
  const available =
    layout.clientHeight - heading.offsetHeight - spacing.heading - progress.offsetHeight - meterGap
  const columns = clamp(Math.floor((width + gap) / (dot + gap)), 2, BAND_COUNT)
  const rows = Math.max(1, Math.floor((available + gap) / (dot + gap)))

  return { columns, rows, width, height: rows * dot + (rows - 1) * gap, dot, gap }
}

function drawDots(
  canvasContext: CanvasRenderingContext2D,
  grid: Grid,
  levels: readonly number[],
  palette: Palette,
): void {
  const step = (grid.width - grid.dot) / (grid.columns - 1)
  const radius = grid.dot / 2

  for (let column = 0; column < grid.columns; column++) {
    const lit = Math.max(1, Math.round((levels[column] ?? 0) * grid.rows))
    const x = radius + column * step

    for (let row = 0; row < grid.rows; row++) {
      const y = grid.height - radius - row * (grid.dot + grid.gap)
      const paint =
        PAINT_TOKENS[
          Math.min(PAINT_TOKENS.length - 1, Math.floor((row * PAINT_TOKENS.length) / grid.rows))
        ]

      canvasContext.fillStyle = row < lit ? palette[paint] : palette['surface-sunken']
      canvasContext.beginPath()
      canvasContext.arc(x, y, radius, 0, 2 * Math.PI)
      canvasContext.fill()
    }
  }
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const canvas = byId<HTMLCanvasElement>('dots')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)
  Renderer.writeTrackLabels(context)

  await loadCover(byId<HTMLImageElement>('cover-image'), context.properties.cover)
  await document.fonts.ready

  Renderer.clampTrackLabels(context)

  const progress = byId('progress')
  const grid = gridFor(
    byId('layout'),
    byId('heading'),
    byId('meter'),
    progress,
    readSpacing(screenElement),
  )

  canvas.style.height = `${grid.height}px`
  canvas.width = grid.width
  canvas.height = grid.height

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentPalette = readOnStyleChange(screenElement, () => readColors(probe, COLOR_TOKENS))

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)
    drawDots(canvasContext, grid, context.levelsAt(time, grid.columns), currentPalette())
  })
}

void main()
