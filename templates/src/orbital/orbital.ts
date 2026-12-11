import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { toChannels, type Channels } from '../shared/hex.ts'
import { Renderer, type Screen } from '../common.ts'
import {
  byId,
  clamp,
  context2d,
  loadCover,
  loopedSpeed,
  readColors,
  readLength,
  readOnStyleChange,
} from '../helpers.ts'

type ProjectedPoint = readonly [number, number, number]

interface Layout {
  centerX: number
  centerY: number
  scale: number
}

interface Theme {
  fog: Channels
  lineStrong: Channels
  inverse: Channels
  night: string
  radius: number
}

interface Speeds {
  yaw: number
  bead: number
}

interface Dot {
  x: number
  y: number
  z: number
  mix: number
}

const BAND_COUNT = STYLE_BAND_COUNTS.orbital
const COLOR_TOKENS = ['fog', 'line-strong', 'inverse', 'night'] as const

const BOARD_SCALE = 0.8
const BOARD_CENTER_OFFSET = 30
const EXTENT_X = 330
const EXTENT_Y = 272

const RING_COUNT = 3
const RING_RADIUS = 180
const RING_GAIN = 80
const RING_TILT = 1.3
const RING_SEGMENTS = 144
const YAW_SPEED = 0.3
const BEAD_SPEED = 1.6
const CAMERA_DISTANCE = 1400
const DEPTH_REACH = 320
const WIRE_BUCKETS = 6
const WIRE_MIXES = [45, 55, 65, 75, 85, 100]
const WIRE_WIDTH = 1.5
const DOT_RADIUS = 6
const COVER_SIZE = 240

function readRgb(canvasContext: CanvasRenderingContext2D, value: string): Channels {
  canvasContext.fillStyle = '#000000'
  canvasContext.fillStyle = value

  const normalized = String(canvasContext.fillStyle)

  if (normalized.startsWith('#')) return toChannels(normalized)

  const channels = normalized.match(/[\d.]+/g) ?? ['0', '0', '0']

  return [Number(channels[0]), Number(channels[1]), Number(channels[2])]
}

function mix(first: Channels, second: Channels, percent: number): string {
  const weight = percent / 100
  const channels = first.map((channel, index) =>
    Math.round(channel * weight + second[index] * (1 - weight)),
  )

  return `rgb(${channels.join(', ')})`
}

function readTheme(
  screenElement: HTMLElement,
  probe: HTMLElement,
  canvasContext: CanvasRenderingContext2D,
): Theme {
  const style = getComputedStyle(screenElement)
  const colors = readColors(probe, COLOR_TOKENS)

  return {
    fog: readRgb(canvasContext, colors.fog),
    lineStrong: readRgb(canvasContext, colors['line-strong']),
    inverse: readRgb(canvasContext, colors.inverse),
    night: colors.night,
    radius: readLength(style, '--radius-section'),
  }
}

function bandLevel(levels: readonly number[], ring: number): number {
  const from = Math.floor((ring * levels.length) / RING_COUNT)
  const to = Math.floor(((ring + 1) * levels.length) / RING_COUNT)
  let total = 0

  for (let band = from; band < to; band++) total += levels[band] || 0

  return Math.min(1, (total / Math.max(1, to - from)) * (1 + (ring / RING_COUNT) * 0.9))
}

function drawCover(
  canvasContext: CanvasRenderingContext2D,
  layout: Layout,
  theme: Theme,
  cover: HTMLImageElement | null,
): void {
  const size = COVER_SIZE * layout.scale
  const left = layout.centerX - size / 2
  const top = layout.centerY - size / 2

  canvasContext.save()
  canvasContext.beginPath()
  canvasContext.roundRect(left, top, size, size, theme.radius)
  canvasContext.fillStyle = theme.night
  canvasContext.fill()

  if (cover) {
    canvasContext.clip()

    const crop = Math.min(cover.naturalWidth, cover.naturalHeight)

    canvasContext.drawImage(
      cover,
      (cover.naturalWidth - crop) / 2,
      (cover.naturalHeight - crop) / 2,
      crop,
      crop,
      left,
      top,
      size,
      size,
    )
  }

  canvasContext.restore()
}

function drawAtom(
  canvasContext: CanvasRenderingContext2D,
  time: number,
  levels: readonly number[],
  layout: Layout,
  theme: Theme,
  cover: HTMLImageElement | null,
  speeds: Speeds,
): void {
  const camera = CAMERA_DISTANCE * layout.scale
  const reach = DEPTH_REACH * layout.scale
  const sinTilt = Math.sin(RING_TILT)
  const cosTilt = Math.cos(RING_TILT)
  const buckets: ProjectedPoint[][] = Array.from({ length: WIRE_BUCKETS }, () => [])
  const dots: Dot[] = []

  function project(x: number, z: number, yaw: number): ProjectedPoint {
    const tiltedY = -z * sinTilt
    const tiltedZ = z * cosTilt
    const turnedX = x * Math.cos(yaw) + tiltedZ * Math.sin(yaw)
    const turnedZ = -x * Math.sin(yaw) + tiltedZ * Math.cos(yaw)
    const perspective = camera / (camera - turnedZ)

    return [layout.centerX + turnedX * perspective, layout.centerY + tiltedY * perspective, turnedZ]
  }

  function depthOf(z: number): number {
    return clamp((z / reach + 1) / 2, 0, 1)
  }

  for (let ring = 0; ring < RING_COUNT; ring++) {
    const radius = (RING_RADIUS + bandLevel(levels, ring) * RING_GAIN) * layout.scale
    const yaw = (ring * Math.PI) / 3 + time * speeds.yaw
    let previous = project(radius, 0, yaw)

    for (let segment = 1; segment <= RING_SEGMENTS; segment++) {
      const angle = (segment / RING_SEGMENTS) * 2 * Math.PI
      const next = project(Math.cos(angle) * radius, Math.sin(angle) * radius, yaw)
      const bucket = clamp(
        Math.floor(depthOf((previous[2] + next[2]) / 2) * WIRE_BUCKETS),
        0,
        WIRE_BUCKETS - 1,
      )

      buckets[bucket].push(previous, next)
      previous = next
    }

    const beadAngle = time * speeds.bead + (ring * 2 * Math.PI) / RING_COUNT
    const [x, y, z] = project(Math.cos(beadAngle) * radius, Math.sin(beadAngle) * radius, yaw)

    dots.push({ x, y, z, mix: Math.round(100 - (1 - depthOf(z)) * 60) })
  }

  function strokeBuckets(from: number, to: number): void {
    canvasContext.lineWidth = WIRE_WIDTH
    canvasContext.lineCap = 'round'
    canvasContext.lineJoin = 'round'

    for (let bucket = from; bucket < to; bucket++) {
      const points = buckets[bucket]

      if (!points.length) continue

      canvasContext.beginPath()

      for (let index = 0; index < points.length; index += 2) {
        canvasContext.moveTo(points[index][0], points[index][1])
        canvasContext.lineTo(points[index + 1][0], points[index + 1][1])
      }

      canvasContext.strokeStyle = mix(theme.lineStrong, theme.fog, WIRE_MIXES[bucket])
      canvasContext.stroke()
    }
  }

  function fillDots(front: boolean): void {
    for (const dot of dots) {
      if (dot.z >= 0 !== front) continue

      canvasContext.beginPath()
      canvasContext.arc(dot.x, dot.y, DOT_RADIUS, 0, 2 * Math.PI)
      canvasContext.fillStyle = mix(theme.inverse, theme.fog, dot.mix)
      canvasContext.fill()
    }
  }

  strokeBuckets(0, WIRE_BUCKETS / 2)
  fillDots(false)
  drawCover(canvasContext, layout, theme, cover)
  strokeBuckets(WIRE_BUCKETS / 2, WIRE_BUCKETS)
  fillDots(true)
}

function placeCanvas(
  canvas: HTMLCanvasElement,
  screen: Screen,
  screenElement: HTMLElement,
): Layout {
  const style = getComputedStyle(screenElement)
  const gap = readLength(style, '--space-3')
  const margin = readLength(style, '--space-margin')
  const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const header = byId('header')
  const top = Math.ceil(header.offsetTop + header.offsetHeight + gap)
  const bottom = Math.floor(byId('progress').offsetTop - rootFontSize - gap)
  const { width, height } = screen
  const scale = Math.min(
    width >= height ? BOARD_SCALE : Infinity,
    (bottom - top) / (2 * EXTENT_Y),
    (width - 2 * margin) / (2 * EXTENT_X),
  )
  const extent = EXTENT_Y * scale
  const centerY = clamp(height / 2 + BOARD_CENTER_OFFSET, top + extent, bottom - extent)

  canvas.style.top = `${top}px`
  canvas.width = width
  canvas.height = bottom - top

  return { centerX: width / 2, centerY: centerY - top, scale }
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const canvas = byId<HTMLCanvasElement>('atom')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)
  Renderer.writeTrackLabels(context)

  const coverImage = new Image()
  const cover = (await loadCover(coverImage, context.properties.cover)) ? coverImage : null

  await document.fonts.ready

  Renderer.clampTrackLabels(context)

  const layout = placeCanvas(canvas, screen, screenElement)
  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentTheme = readOnStyleChange(screenElement, () =>
    readTheme(screenElement, probe, canvasContext),
  )
  const speeds: Speeds = {
    yaw: loopedSpeed(YAW_SPEED, context),
    bead: loopedSpeed(BEAD_SPEED, context),
  }

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)
    drawAtom(
      canvasContext,
      time,
      context.levelsAt(time, BAND_COUNT),
      layout,
      currentTheme(),
      cover,
      speeds,
    )
  })
}

void main()
