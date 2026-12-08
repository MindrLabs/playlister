import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { Renderer, type Screen } from '../common.ts'
import {
  byId,
  clamp,
  context2d,
  readColors,
  readLength,
  readOnStyleChange,
  shrinkFont,
} from '../helpers.ts'

type LayoutMode = 'row' | 'stack'

interface Layout {
  mode: LayoutMode
  infoWidth: number
  dividerX: number
  waveWidth: number
  waveHeight: number
  laneScale: number
}

interface Lane {
  firstBand: number
  middle: number
  height: number
  cycles: number
  speed: number
}

type Point = readonly [number, number]

const BAND_COUNT = STYLE_BAND_COUNTS.veiled
const LANE_BAND_COUNT = 8
const COLOR_TOKENS = ['signal-ink'] as const

const LANES: readonly Lane[] = [
  { firstBand: 16, middle: 58, height: 30, cycles: 13, speed: 1.6 },
  { firstBand: 8, middle: 208, height: 56, cycles: 5.5, speed: 0.8 },
  { firstBand: 0, middle: 428, height: 100, cycles: 2, speed: 0.35 },
]

const SAMPLE_COUNT = 320
const MIRROR_SCALE = 0.6
const MIRROR_PHASE = 0.9
const FILL_ALPHA = 0.28
const LINE_WIDTH = 2
const CANVAS_PADDING = 4

const BOARD_CONTENT_WIDTH = 1152
const BOARD_INFO_WIDTH = 400
const BOARD_DIVIDER_OFFSET = 454
const BOARD_WAVE_WIDTH = 644
const BOARD_WAVE_HEIGHT = 528
const STACK_WAVE_SHARE = 0.5

const TITLE_MINIMUM_SIZE = 24
const TITLE_STEP = 2

function layoutFor(screen: Screen, inset: number): Layout {
  const contentWidth = screen.width - 2 * inset
  const contentHeight = screen.height - 2 * inset

  if (screen.width > screen.height) {
    const scale = Math.min(1, contentWidth / BOARD_CONTENT_WIDTH)

    return {
      mode: 'row',
      infoWidth: Math.round(BOARD_INFO_WIDTH * scale),
      dividerX: inset + Math.round(BOARD_DIVIDER_OFFSET * scale),
      waveWidth: Math.round(BOARD_WAVE_WIDTH * scale),
      waveHeight: BOARD_WAVE_HEIGHT,
      laneScale: 1,
    }
  }

  const waveHeight = Math.round(
    Math.min(
      (BOARD_WAVE_HEIGHT * contentWidth) / BOARD_WAVE_WIDTH,
      contentHeight * STACK_WAVE_SHARE,
    ),
  )

  return {
    mode: 'stack',
    infoWidth: contentWidth,
    dividerX: inset,
    waveWidth: contentWidth,
    waveHeight,
    laneScale: waveHeight / BOARD_WAVE_HEIGHT,
  }
}

function applyLayout(screenElement: HTMLElement, layout: Layout): void {
  screenElement.dataset.layout = layout.mode
  screenElement.style.setProperty('--info-width', `${layout.infoWidth}px`)
  screenElement.style.setProperty('--divider-x', `${layout.dividerX}px`)
  screenElement.style.setProperty('--wave-width', `${layout.waveWidth}px`)
  screenElement.style.setProperty('--wave-height', `${layout.waveHeight}px`)
  screenElement.style.setProperty('--lane-scale', `${layout.laneScale}`)
  screenElement.style.setProperty('--canvas-padding', `${CANVAS_PADDING}px`)
}

function fitTitle(title: HTMLElement, info: HTMLElement, meta: HTMLElement, gap: number): void {
  const available = info.clientHeight - meta.offsetHeight - gap

  shrinkFont(
    title,
    TITLE_MINIMUM_SIZE,
    TITLE_STEP,
    () => title.scrollWidth > title.clientWidth || title.offsetHeight > available,
  )
}

function envelope(levels: readonly number[], position: number): number {
  const last = levels.length - 1
  const scaled = clamp(position, 0, 1) * last
  const lower = Math.floor(scaled)
  const upper = Math.min(last, lower + 1)
  const mix = (1 - Math.cos((scaled - lower) * Math.PI)) / 2

  return levels[lower] * (1 - mix) + levels[upper] * mix
}

function traceLane(
  levels: readonly number[],
  lane: Lane,
  layout: Layout,
  time: number,
): { line: Point[]; mirror: Point[] } {
  const line: Point[] = []
  const mirror: Point[] = []
  const middle = CANVAS_PADDING + lane.middle * layout.laneScale

  for (let sample = 0; sample <= SAMPLE_COUNT; sample++) {
    const position = sample / SAMPLE_COUNT
    const x = CANVAS_PADDING + position * layout.waveWidth
    const edge = Math.sin(position * Math.PI)
    const amplitude = envelope(levels, position) * lane.height * layout.laneScale * edge
    const phase = 2 * Math.PI * (position * lane.cycles - time * lane.speed)

    line.push([x, middle - amplitude * Math.sin(phase)])
    mirror.push([x, middle - amplitude * MIRROR_SCALE * Math.sin(phase - MIRROR_PHASE)])
  }

  return { line, mirror }
}

function addPolyline(path: Path2D, points: readonly Point[]): void {
  points.forEach(([x, y], index) => (index === 0 ? path.moveTo(x, y) : path.lineTo(x, y)))
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const titleElement = byId('title')
  const canvas = byId<HTMLCanvasElement>('wave-canvas')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)

  const style = getComputedStyle(screenElement)
  const layout = layoutFor(screen, readLength(style, '--space-16'))

  applyLayout(screenElement, layout)
  Renderer.writeTrackLabels(context)

  await document.fonts.ready

  fitTitle(titleElement, byId('info'), byId('meta'), readLength(style, '--space-5'))

  canvas.width = canvas.clientWidth
  canvas.height = canvas.clientHeight

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentPalette = readOnStyleChange(screenElement, () => readColors(probe, COLOR_TOKENS))

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)

    const levels = context.levelsAt(time, BAND_COUNT)

    const fill = new Path2D()
    const stroke = new Path2D()

    for (const lane of LANES) {
      const laneLevels = levels.slice(lane.firstBand, lane.firstBand + LANE_BAND_COUNT)
      const { line, mirror } = traceLane(laneLevels, lane, layout, time)

      addPolyline(stroke, line)
      addPolyline(fill, [...line, ...mirror.reverse()])
      fill.closePath()
    }

    const ink = currentPalette()['signal-ink']

    canvasContext.fillStyle = ink
    canvasContext.globalAlpha = FILL_ALPHA
    canvasContext.fill(fill)
    canvasContext.globalAlpha = 1
    canvasContext.strokeStyle = ink
    canvasContext.lineWidth = LINE_WIDTH
    canvasContext.lineJoin = 'round'
    canvasContext.stroke(stroke)
  })
}

void main()
