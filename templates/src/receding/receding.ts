import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { Renderer, type Screen } from '../common.ts'
import {
  byId,
  context2d,
  formatTime,
  readColors,
  readLength,
  readOnStyleChange,
} from '../helpers.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.receding

const RING_COUNT = 14
const RING_INSET = 50
const RING_TEXT_SIZE = 30
const RING_MINIMUM_TEXT_SIZE = 3
const RING_REACH = 1.3
const RING_BASS_REACH = 0.08
const RING_FLOOR = 0.02

const BEAT_SECONDS = 0.5
const SURGE_SHARPNESS = 6
const DRIFT_SPEED = 0.6
const SURGE_STEP = 0.35

const CROSSHAIR_REACH = 12

const WORDMARK_TRACKING = 0.01
const TITLE_TRACKING = 0.013
const UI_TRACKING = 0.019

const MEASURE_SIZE = 100
const ELLIPSIS = '…'
const DIGIT = /[0-9]/
const DIGITS = '0123456789'

const COLOR_TOKENS = [
  'ground',
  'ink',
  'muted',
  'faint',
  'ghost',
  'label',
  'line',
  'crosshair',
  'highlight',
] as const

type ColorToken = (typeof COLOR_TOKENS)[number]
type Palette = Record<ColorToken, string>

const RING_TONES: readonly ColorToken[] = [
  'ghost',
  'ghost',
  'ghost',
  'faint',
  'faint',
  'faint',
  'muted',
  'muted',
  'muted',
  'ink',
  'ink',
  'ink',
  'ink',
  'ink',
]

interface Typeface {
  weight: string
  size: number
  lineHeight: number
  family: string
  tracking: number
}

interface Spacing {
  space1: number
  space2: number
  space6: number
  space8: number
  space12: number
  hair: number
  rule: number
}

interface Edge {
  fromEnd: boolean
  offset: number
}

interface Label {
  text: string
  face: Typeface
  tabular: boolean
  highlighted: boolean
  horizontal: Edge
  vertical: Edge
}

interface Ring {
  x: number
  y: number
  width: number
  height: number
  size: number
  tone: ColorToken
}

interface RingTexts {
  top: string
  bottom: string
}

function readSpacing(screenElement: HTMLElement, scale: number): Spacing {
  const style = getComputedStyle(screenElement)
  const devicePixel = 1 / scale

  return {
    space1: readLength(style, '--space-1'),
    space2: readLength(style, '--space-2'),
    space6: readLength(style, '--space-6'),
    space8: readLength(style, '--space-8'),
    space12: readLength(style, '--space-12'),
    hair: Math.max(devicePixel, readLength(style, '--stroke-hair')),
    rule: Math.max(devicePixel, readLength(style, '--stroke-rule')),
  }
}

function readTypeface(probe: HTMLElement, token: string, tracking: number): Typeface {
  probe.style.font = `var(--${token})`

  const style = getComputedStyle(probe)
  const size = parseFloat(style.fontSize)
  const lineHeight = parseFloat(style.lineHeight)
  const face = {
    weight: style.fontWeight,
    size,
    lineHeight: Number.isFinite(lineHeight) ? lineHeight : size,
    family: style.fontFamily,
    tracking,
  }

  probe.style.font = ''

  return face
}

function fontOf(face: Typeface, size = face.size): string {
  return `${face.weight} ${size}px ${face.family}`
}

function applyFace(
  canvasContext: CanvasRenderingContext2D,
  face: Typeface,
  size = face.size,
): void {
  canvasContext.font = fontOf(face, size)
  canvasContext.letterSpacing = `${face.tracking * size}px`
  canvasContext.textAlign = 'left'
  canvasContext.textBaseline = 'alphabetic'
}

function baselineOffset(canvasContext: CanvasRenderingContext2D, lineHeight: number): number {
  const textMetrics = canvasContext.measureText(DIGITS)
  const ascent = textMetrics.fontBoundingBoxAscent
  const descent = textMetrics.fontBoundingBoxDescent

  return (lineHeight - ascent - descent) / 2 + ascent
}

function digitCell(canvasContext: CanvasRenderingContext2D): number {
  return Math.max(...[...DIGITS].map((digit) => canvasContext.measureText(digit).width))
}

function textAdvance(
  canvasContext: CanvasRenderingContext2D,
  text: string,
  tabular: boolean,
): number {
  if (!tabular) return canvasContext.measureText(text).width

  const cell = digitCell(canvasContext)

  return [...text].reduce(
    (total, character) =>
      total + (DIGIT.test(character) ? cell : canvasContext.measureText(character).width),
    0,
  )
}

function fillRun(
  canvasContext: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tabular: boolean,
): void {
  if (!tabular) {
    canvasContext.fillText(text, x, y)
    return
  }

  const cell = digitCell(canvasContext)
  let cursor = x

  for (const character of text) {
    const width = canvasContext.measureText(character).width
    const advance = DIGIT.test(character) ? cell : width

    canvasContext.fillText(character, cursor + (advance - width) / 2, y)
    cursor += advance
  }
}

function fitText(
  canvasContext: CanvasRenderingContext2D,
  text: string,
  maximumWidth: number,
): string {
  if (canvasContext.measureText(text).width <= maximumWidth) return text

  const characters = [...text]

  while (characters.length > 1) {
    characters.pop()

    const candidate = `${characters.join('').trimEnd()}${ELLIPSIS}`

    if (canvasContext.measureText(candidate).width <= maximumWidth) return candidate
  }

  return ELLIPSIS
}

function repeatToFill(
  canvasContext: CanvasRenderingContext2D,
  face: Typeface,
  text: string,
  ringWidth: number,
): string {
  applyFace(canvasContext, face, MEASURE_SIZE)

  const advancePerFontPixel = canvasContext.measureText(`${text} `).width / MEASURE_SIZE
  const repeats = Math.ceil(ringWidth / RING_TEXT_SIZE / Math.max(advancePerFontPixel, 1e-3)) + 1

  return new Array(repeats).fill(text).join(' ')
}

function ringsAt(time: number, bass: number, screen: Screen): Ring[] {
  const beatPhase = (time % BEAT_SECONDS) / BEAT_SECONDS
  const surge =
    Math.floor(time / BEAT_SECONDS) +
    (1 - Math.exp(-beatPhase * SURGE_SHARPNESS)) / (1 - Math.exp(-SURGE_SHARPNESS))
  const phase = (time * DRIFT_SPEED + surge * SURGE_STEP) % 1
  const baseWidth = screen.width - RING_INSET * 2
  const baseHeight = screen.height - RING_INSET * 2
  const rings: Ring[] = []

  for (let ring = 0; ring < RING_COUNT; ring++) {
    const depth = (ring + phase) / RING_COUNT
    const scale = Math.pow(depth, 3) * (RING_REACH + bass * RING_BASS_REACH) + RING_FLOOR
    const width = baseWidth * scale
    const height = baseHeight * scale

    rings.push({
      x: screen.width / 2 - width / 2,
      y: screen.height / 2 - height / 2,
      width,
      height,
      size: Math.max(RING_MINIMUM_TEXT_SIZE, RING_TEXT_SIZE * scale),
      tone: RING_TONES[ring],
    })
  }

  return rings
}

function drawRing(
  canvasContext: CanvasRenderingContext2D,
  ring: Ring,
  color: string,
  face: Typeface,
  texts: RingTexts,
  spacing: Spacing,
): void {
  const hair = spacing.hair
  const innerX = ring.x + hair
  const innerY = ring.y + hair
  const innerWidth = ring.width - hair * 2
  const innerHeight = ring.height - hair * 2

  canvasContext.strokeStyle = color
  canvasContext.lineWidth = hair
  canvasContext.strokeRect(
    ring.x + hair / 2,
    ring.y + hair / 2,
    Math.max(0, ring.width - hair),
    Math.max(0, ring.height - hair),
  )

  if (innerWidth <= 0 || innerHeight <= 0) return

  const lineHeight = (face.lineHeight / face.size) * ring.size

  canvasContext.save()
  canvasContext.beginPath()
  canvasContext.rect(innerX, innerY, innerWidth, innerHeight)
  canvasContext.clip()

  applyFace(canvasContext, face, ring.size)
  canvasContext.fillStyle = color

  const offset = baselineOffset(canvasContext, lineHeight)

  canvasContext.fillText(texts.top, innerX, innerY + spacing.space1 + offset)
  canvasContext.fillText(
    texts.bottom,
    innerX,
    innerY + innerHeight - spacing.space1 - lineHeight + offset,
  )
  canvasContext.restore()
}

function drawCrosshair(
  canvasContext: CanvasRenderingContext2D,
  screen: Screen,
  color: string,
  spacing: Spacing,
): void {
  const centerX = screen.width / 2
  const centerY = screen.height / 2

  canvasContext.strokeStyle = color
  canvasContext.lineWidth = spacing.rule
  canvasContext.beginPath()
  canvasContext.moveTo(centerX - CROSSHAIR_REACH, centerY)
  canvasContext.lineTo(centerX + CROSSHAIR_REACH, centerY)
  canvasContext.moveTo(centerX, centerY - CROSSHAIR_REACH)
  canvasContext.lineTo(centerX, centerY + CROSSHAIR_REACH)
  canvasContext.stroke()
}

function edgePosition(edge: Edge, extent: number, size: number): number {
  return edge.fromEnd ? extent - edge.offset - size : edge.offset
}

function drawLabel(
  canvasContext: CanvasRenderingContext2D,
  label: Label,
  screen: Screen,
  palette: Palette,
  spacing: Spacing,
): void {
  const hair = spacing.hair

  applyFace(canvasContext, label.face)

  const textWidth = textAdvance(canvasContext, label.text, label.tabular)
  const width = textWidth + (spacing.space2 + hair) * 2
  const height = label.face.lineHeight + (spacing.space1 + hair) * 2
  const x = edgePosition(label.horizontal, screen.width, width)
  const y = edgePosition(label.vertical, screen.height, height)

  canvasContext.fillStyle = label.highlighted ? palette.highlight : palette.label
  canvasContext.fillRect(x, y, width, height)
  canvasContext.strokeStyle = palette.line
  canvasContext.lineWidth = hair
  canvasContext.strokeRect(x + hair / 2, y + hair / 2, width - hair, height - hair)

  canvasContext.fillStyle = palette.ink
  fillRun(
    canvasContext,
    label.text,
    x + hair + spacing.space2,
    y + hair + spacing.space1 + baselineOffset(canvasContext, label.face.lineHeight),
    label.tabular,
  )
}

function fittedLabelText(
  canvasContext: CanvasRenderingContext2D,
  text: string,
  face: Typeface,
  left: number,
  screen: Screen,
  spacing: Spacing,
): string {
  applyFace(canvasContext, face)

  const maximumWidth = screen.width - left - spacing.space12 - (spacing.space2 + spacing.hair) * 2

  return fitText(canvasContext, text, maximumWidth)
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const canvas = byId<HTMLCanvasElement>('tunnel')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)

  const { title, artist } = context
  const spacing = readSpacing(screenElement, screen.scale)
  const wordmarkFace = readTypeface(probe, 'text-wordmark', WORDMARK_TRACKING)
  const titleFace = readTypeface(probe, 'text-title', TITLE_TRACKING)
  const uiFace = readTypeface(probe, 'text-ui', UI_TRACKING)
  const sample = `${title}${artist}${title.toUpperCase()}${artist.toUpperCase()}${DIGITS}:${ELLIPSIS}`

  await Promise.all(
    [wordmarkFace, titleFace, uiFace].map((face) => document.fonts.load(fontOf(face), sample)),
  )
  await document.fonts.ready

  canvas.width = screen.width
  canvas.height = screen.height

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const ringWidth = screen.width - RING_INSET * 2
  const ringTexts: RingTexts = {
    top: repeatToFill(canvasContext, wordmarkFace, title.toUpperCase(), ringWidth),
    bottom: repeatToFill(canvasContext, wordmarkFace, artist.toUpperCase(), ringWidth),
  }
  const titleLeft = spacing.space12
  const artistLeft = spacing.space12 + spacing.space8
  const fixedLabels: Label[] = [
    {
      text: fittedLabelText(canvasContext, title, titleFace, titleLeft, screen, spacing),
      face: titleFace,
      tabular: false,
      highlighted: false,
      horizontal: { fromEnd: false, offset: titleLeft },
      vertical: { fromEnd: false, offset: spacing.space12 },
    },
    {
      text: fittedLabelText(canvasContext, artist, uiFace, artistLeft, screen, spacing),
      face: uiFace,
      tabular: false,
      highlighted: false,
      horizontal: { fromEnd: false, offset: artistLeft },
      vertical: { fromEnd: false, offset: spacing.space12 + spacing.space8 },
    },
  ]
  const totalLabel: Label = {
    text: formatTime(context.duration),
    face: uiFace,
    tabular: true,
    highlighted: false,
    horizontal: { fromEnd: true, offset: spacing.space12 + spacing.space6 },
    vertical: { fromEnd: true, offset: spacing.space12 + spacing.space8 },
  }

  const currentPalette = readOnStyleChange(screenElement, () => readColors(probe, COLOR_TOKENS))

  Renderer.start(context, (time) => {
    const palette = currentPalette()
    const [bass] = context.levelsAt(time, BAND_COUNT)
    const elapsedLabel: Label = {
      text: formatTime(time),
      face: titleFace,
      tabular: true,
      highlighted: true,
      horizontal: { fromEnd: true, offset: spacing.space8 + spacing.space6 },
      vertical: { fromEnd: true, offset: spacing.space12 },
    }

    canvasView.apply(canvasContext)
    canvasContext.fillStyle = palette.ground
    canvasContext.fillRect(0, 0, canvasView.width, canvasView.height)

    for (const ring of ringsAt(time, bass, screen)) {
      drawRing(canvasContext, ring, palette[ring.tone], wordmarkFace, ringTexts, spacing)
    }

    drawCrosshair(canvasContext, screen, palette.crosshair, spacing)

    for (const label of [...fixedLabels, elapsedLabel, totalLabel]) {
      drawLabel(canvasContext, label, screen, palette, spacing)
    }
  })
}

void main()
