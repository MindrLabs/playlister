import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { Renderer } from '../common.ts'
import {
  byId,
  clamp,
  clampLines,
  context2d,
  formatTime,
  readLength,
  readOnStyleChange,
  readToken,
} from '../helpers.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.angular

const OUTLINE_RADIUS = 360
const MAJOR_TICK_RADIUS = 340
const MINOR_TICK_RADIUS = 350
const TICK_STEP_DEGREES = 5
const MAJOR_TICK_DEGREES = 30
const TRACK_OUTER_RADIUS = 320
const TRACK_SPACING = 9
const MINIMUM_SWEEP = 0.02
const NEEDLE_RADIUS = 380
const TIP_HALF_SIZE = 7
const HUB_RADIUS = 5
const INK_STROKE_WIDTH = 2
const NEEDLE_STROKE_WIDTH = 2
const GUIDE_INSET = 30
const GUIDE_HALF_SIZE = 14
const MINIMUM_ARTIST_WIDTH = 160
const CANVAS_BLEED = 2

type Point = readonly [number, number]

interface Tokens {
  space1: number
  space2: number
  space4: number
  strokeLine: number
  headlineFont: string
  monoFont: string
}

interface Dial {
  centerX: number
  centerY: number
  scale: number
  artistWidth: number
}

interface Bounds {
  left: number
  top: number
  width: number
  height: number
}

interface Note {
  width: number
  height: number
  reach: number
}

interface Palette {
  ground: string
  ink: string
  arc: string
  needle: string
}

function pointAt(dial: Dial, radius: number, angle: number): Point {
  return [dial.centerX + radius * Math.cos(angle), dial.centerY - radius * Math.sin(angle)]
}

function formatPoint(point: Point): string {
  return `${point[0].toFixed(1)} ${point[1].toFixed(1)}`
}

function readTokens(element: HTMLElement): Tokens {
  const style = getComputedStyle(element)

  return {
    space1: readLength(style, '--space-1'),
    space2: readLength(style, '--space-2'),
    space4: readLength(style, '--space-4'),
    strokeLine: readLength(style, '--stroke-line'),
    headlineFont: readToken(style, '--text-headline'),
    monoFont: readToken(style, '--text-mono'),
  }
}

function readPalette(element: HTMLElement): Palette {
  const style = getComputedStyle(element)

  return {
    ground: readToken(style, '--ground'),
    ink: readToken(style, '--ink'),
    arc: readToken(style, '--arc'),
    needle: readToken(style, '--needle'),
  }
}

function measureNote(
  canvasContext: CanvasRenderingContext2D,
  label: string,
  labelHeight: number,
  tokens: Tokens,
): Note {
  const textWidth = canvasContext.measureText(label).width
  const height = labelHeight + 2 * tokens.space1 + 2 * tokens.strokeLine

  return {
    width: textWidth + 2 * tokens.space2 + 2 * tokens.strokeLine,
    height,
    reach: Math.max(TIP_HALF_SIZE, height / 2),
  }
}

function layoutDial(
  width: number,
  height: number,
  titleBottom: number,
  labelHeight: number,
  totalWidth: number,
  note: Note,
  tokens: Tokens,
): Dial {
  const space = tokens.space4
  const centerX = width / 2
  const noteExtent = space + note.width
  const horizontalScale = Math.min(
    (centerX - space - noteExtent) / NEEDLE_RADIUS,
    (centerX - space - TIP_HALF_SIZE) / NEEDLE_RADIUS,
  )
  const leftClearance = (scale: number): number =>
    centerX - (NEEDLE_RADIUS * scale + TIP_HALF_SIZE) - 2 * space
  const rightClearance = (scale: number): number =>
    width - 2 * space - totalWidth - (centerX + NEEDLE_RADIUS * scale + noteExtent)

  const fittedScale = Math.min(1, horizontalScale)
  const besideLabels =
    leftClearance(fittedScale) >= MINIMUM_ARTIST_WIDTH && rightClearance(fittedScale) >= 0
  const centerY = besideLabels ? height - space : height - 4 * space - labelHeight - note.reach
  const scale = Math.min(fittedScale, (centerY - note.reach - space - titleBottom) / NEEDLE_RADIUS)

  return {
    centerX,
    centerY,
    scale,
    artistWidth: besideLabels ? leftClearance(scale) : width - 3 * space - totalWidth,
  }
}

function canvasBounds(dial: Dial, note: Note, panelHeight: number, tokens: Tokens): Bounds {
  const needleRadius = NEEDLE_RADIUS * dial.scale
  const left = Math.floor(dial.centerX - needleRadius - TIP_HALF_SIZE - CANVAS_BLEED)
  const right = Math.ceil(dial.centerX + needleRadius + tokens.space4 + note.width + CANVAS_BLEED)
  const top = Math.floor(dial.centerY - needleRadius - note.reach - CANVAS_BLEED)
  const bottom = Math.min(panelHeight, Math.ceil(dial.centerY + note.reach + CANVAS_BLEED))

  return { left, top, width: right - left, height: bottom - top }
}

function outlinePath(dial: Dial): string {
  const radius = OUTLINE_RADIUS * dial.scale

  return `M${formatPoint(pointAt(dial, radius, Math.PI))}A${radius} ${radius} 0 0 1 ${formatPoint(pointAt(dial, radius, 0))}Z`
}

function ticksPath(dial: Dial): string {
  let path = ''

  for (let degrees = 0; degrees <= 180; degrees += TICK_STEP_DEGREES) {
    const angle = (degrees * Math.PI) / 180
    const inner = degrees % MAJOR_TICK_DEGREES === 0 ? MAJOR_TICK_RADIUS : MINOR_TICK_RADIUS

    path += `M${formatPoint(pointAt(dial, OUTLINE_RADIUS * dial.scale, angle))}`
    path += `L${formatPoint(pointAt(dial, inner * dial.scale, angle))}`
  }

  return path
}

function trackRadius(dial: Dial, band: number): number {
  return (TRACK_OUTER_RADIUS - band * TRACK_SPACING) * dial.scale
}

function tracksPath(dial: Dial): string {
  let path = ''

  for (let band = 0; band < BAND_COUNT; band++) {
    const radius = trackRadius(dial, band)

    path += `M${formatPoint(pointAt(dial, radius, Math.PI))}`
    path += `A${radius} ${radius} 0 0 1 ${formatPoint(pointAt(dial, radius, 0))}`
  }

  return path
}

function guidePath(width: number): string {
  const x = width - GUIDE_INSET
  const y = GUIDE_INSET

  return `M${x} ${y - GUIDE_HALF_SIZE}L${x + GUIDE_HALF_SIZE} ${y}L${x} ${y + GUIDE_HALF_SIZE}L${x - GUIDE_HALF_SIZE} ${y}Z`
}

function drawFace(width: number, height: number, dial: Dial): void {
  const face = byId('face')

  face.setAttribute('width', String(width))
  face.setAttribute('height', String(height))
  face.setAttribute('viewBox', `0 0 ${width} ${height}`)
  byId('outline').setAttribute('d', outlinePath(dial))
  byId('ticks').setAttribute('d', ticksPath(dial))
  byId('tracks').setAttribute('d', tracksPath(dial))
  byId('guide').setAttribute('d', guidePath(width))
}

function drawArcs(
  canvasContext: CanvasRenderingContext2D,
  dial: Dial,
  levels: readonly number[],
  palette: Palette,
): void {
  canvasContext.strokeStyle = palette.arc
  canvasContext.lineWidth = INK_STROKE_WIDTH
  canvasContext.lineCap = 'round'
  canvasContext.beginPath()

  levels.forEach((level, band) => {
    const radius = trackRadius(dial, band)
    const sweep = clamp(level, MINIMUM_SWEEP, 1) * Math.PI

    canvasContext.moveTo(dial.centerX - radius, dial.centerY)
    canvasContext.arc(dial.centerX, dial.centerY, radius, Math.PI, Math.PI + sweep)
  })

  canvasContext.stroke()
  canvasContext.lineCap = 'butt'
}

function drawNeedle(
  canvasContext: CanvasRenderingContext2D,
  dial: Dial,
  angle: number,
  palette: Palette,
  tokens: Tokens,
): Point {
  const needleRadius = NEEDLE_RADIUS * dial.scale
  const tip = pointAt(dial, needleRadius, angle)
  const tangentX = TIP_HALF_SIZE * Math.sin(angle)
  const tangentY = TIP_HALF_SIZE * Math.cos(angle)
  const outer = pointAt(dial, needleRadius + TIP_HALF_SIZE, angle)
  const inner = pointAt(dial, needleRadius - TIP_HALF_SIZE, angle)

  canvasContext.strokeStyle = palette.needle
  canvasContext.lineWidth = NEEDLE_STROKE_WIDTH
  canvasContext.beginPath()
  canvasContext.moveTo(dial.centerX, dial.centerY)
  canvasContext.lineTo(tip[0], tip[1])
  canvasContext.stroke()

  canvasContext.fillStyle = palette.ground
  canvasContext.lineWidth = tokens.strokeLine
  canvasContext.beginPath()
  canvasContext.moveTo(outer[0], outer[1])
  canvasContext.lineTo(tip[0] + tangentX, tip[1] + tangentY)
  canvasContext.lineTo(inner[0], inner[1])
  canvasContext.lineTo(tip[0] - tangentX, tip[1] - tangentY)
  canvasContext.closePath()
  canvasContext.fill()
  canvasContext.stroke()

  canvasContext.beginPath()
  canvasContext.arc(dial.centerX, dial.centerY, HUB_RADIUS, 0, 2 * Math.PI)
  canvasContext.fill()
  canvasContext.stroke()

  return tip
}

function drawNote(
  canvasContext: CanvasRenderingContext2D,
  tip: Point,
  label: string,
  labelHeight: number,
  palette: Palette,
  tokens: Tokens,
): void {
  const note = measureNote(canvasContext, label, labelHeight, tokens)
  const left = Math.round(tip[0] + tokens.space4)
  const top = Math.round(tip[1] - note.height / 2)
  const inset = tokens.strokeLine / 2

  canvasContext.fillStyle = palette.ground
  canvasContext.fillRect(left, top, note.width, note.height)
  canvasContext.strokeStyle = palette.needle
  canvasContext.lineWidth = tokens.strokeLine
  canvasContext.strokeRect(
    left + inset,
    top + inset,
    note.width - 2 * inset,
    note.height - 2 * inset,
  )
  canvasContext.fillStyle = palette.ink
  canvasContext.textBaseline = 'middle'
  canvasContext.fillText(label, left + tokens.strokeLine + tokens.space2, top + note.height / 2)
}

function applyMonoFont(
  canvasContext: CanvasRenderingContext2D,
  tokens: Tokens,
  spacing: string,
): void {
  canvasContext.font = tokens.monoFont
  canvasContext.letterSpacing = spacing
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const panelElement = byId('panel')
  const titleElement = byId('title')
  const artistElement = byId('artist')
  const totalElement = byId('total')
  const canvas = byId<HTMLCanvasElement>('dial')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)
  Renderer.writeTrackLabels(context)

  const totalLabel = formatTime(context.duration)
  totalElement.textContent = totalLabel

  const tokens = readTokens(screenElement)

  await document.fonts.load(tokens.headlineFont, context.title)
  await document.fonts.ready

  Renderer.clampTrackLabels(context)

  const panelWidth = panelElement.clientWidth
  const panelHeight = panelElement.clientHeight
  const labelHeight = totalElement.offsetHeight
  const monoSpacing = getComputedStyle(totalElement).letterSpacing

  applyMonoFont(canvasContext, tokens, monoSpacing)

  const note = measureNote(canvasContext, totalLabel, labelHeight, tokens)
  const dial = layoutDial(
    panelWidth,
    panelHeight,
    titleElement.offsetTop + titleElement.offsetHeight,
    labelHeight,
    totalElement.offsetWidth,
    note,
    tokens,
  )
  const bounds = canvasBounds(dial, note, panelHeight, tokens)

  artistElement.style.maxWidth = `${Math.max(0, dial.artistWidth)}px`
  clampLines(artistElement, context.artist)
  drawFace(panelWidth, panelHeight, dial)

  canvas.style.left = `${bounds.left}px`
  canvas.style.top = `${bounds.top}px`
  canvas.width = bounds.width
  canvas.height = bounds.height

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentPalette = readOnStyleChange(screenElement, () => readPalette(screenElement))

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)
    canvasContext.translate(-bounds.left, -bounds.top)

    const palette = currentPalette()

    if (context.frames.length) {
      drawArcs(canvasContext, dial, context.levelsAt(time, BAND_COUNT), palette)
    }

    const progress = context.progressAt(time)
    const tip = drawNeedle(canvasContext, dial, Math.PI - progress * Math.PI, palette, tokens)

    applyMonoFont(canvasContext, tokens, monoSpacing)
    drawNote(canvasContext, tip, formatTime(time), labelHeight, palette, tokens)
  })
}

void main()
