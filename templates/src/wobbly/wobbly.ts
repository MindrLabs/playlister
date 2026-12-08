import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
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
  shrinkFont,
} from '../helpers.ts'

interface Rectangle {
  x: number
  y: number
  width: number
  height: number
}

interface Sphere {
  x: number
  y: number
  radius: number
}

interface Layout {
  canvas: Rectangle
  sphere: Sphere
}

interface DepthStroke {
  width: number
  opacity: number
}

interface Spacing {
  inset: number
  gap: number
  cover: number
}

interface Speeds {
  spin: number
  wobbleX: number
  wobbleY: number
  wobbleZ: number
}

type ProjectedPoint = readonly [number, number, number]

const BAND_COUNT = STYLE_BAND_COUNTS.wobbly
const COLOR_TOKENS = ['highlight'] as const

const BOARD_WIDTH = 1280
const BOARD_COLUMN_WIDTH = 464
const BOARD_SPHERE_RIGHT = 220
const BOARD_SPHERE_BOTTOM = 80
const BOARD_SPHERE_RADIUS = 380
const STACK_SPHERE_REACH = 1.25
const STACK_SPHERE_WIDTH_SHARE = 0.55
const STACK_TITLE_SHARE = 0.16

const TITLE_MINIMUM_SIZE = 16
const TITLE_STEP = 2

const RING_COUNT = 14
const RING_SEGMENTS = 72
const MERIDIAN_COUNT = 24
const MERIDIAN_SEGMENTS = 40
const SPIN_SPEED = 0.3
const WOBBLE_SPEED_X = 0.9
const WOBBLE_SPEED_Y = 0.7
const WOBBLE_SPEED_Z = 0.8
const TILT = 0.4
const CAMERA_DISTANCE = 4
const BASE_MAGNITUDE = 0.95
const ENERGY_GAIN = 0.1
const WOBBLE_GAIN = 0.32
const DEPTH_RANGE = 1.3

const DEPTH_STROKES: readonly DepthStroke[] = [
  { width: 0.8, opacity: 0.08 },
  { width: 1, opacity: 0.18 },
  { width: 1.2, opacity: 0.32 },
  { width: 1.4, opacity: 0.5 },
  { width: 1.7, opacity: 0.75 },
  { width: 2, opacity: 1 },
]

function isStacked(screen: Screen): boolean {
  return screen.width < screen.height
}

function boardScale(screen: Screen): number {
  return isStacked(screen) ? 1 : Math.min(1, screen.width / BOARD_WIDTH)
}

function readSpacing(screenElement: HTMLElement, cover: HTMLElement): Spacing {
  const gap = readLength(getComputedStyle(screenElement), '--space-32')

  return { inset: 2 * gap, gap, cover: cover.offsetWidth }
}

function applyColumns(screenElement: HTMLElement, screen: Screen, spacing: Spacing): void {
  const contentWidth = screen.width - 2 * spacing.inset
  const boardColumn = Math.round(BOARD_COLUMN_WIDTH * boardScale(screen))
  const stacked = isStacked(screen)

  screenElement.style.setProperty('--column-width', `${stacked ? contentWidth : boardColumn}px`)
  screenElement.style.setProperty(
    '--artist-width',
    `${stacked ? contentWidth - spacing.cover - spacing.gap : boardColumn}px`,
  )
}

function titleMaximumHeight(screen: Screen, progress: HTMLElement, spacing: Spacing): number {
  if (isStacked(screen)) return screen.height * STACK_TITLE_SHARE

  return screen.height - 2 * spacing.inset - spacing.cover - 2 * spacing.gap - progress.offsetHeight
}

function layoutFor(
  screen: Screen,
  header: HTMLElement,
  footer: HTMLElement,
  spacing: Spacing,
): Layout {
  if (!isStacked(screen)) {
    const scale = boardScale(screen)
    const left = footer.offsetLeft + footer.offsetWidth + spacing.gap

    return {
      canvas: { x: left, y: 0, width: screen.width - left, height: screen.height },
      sphere: {
        x: screen.width - BOARD_SPHERE_RIGHT * scale,
        y: screen.height - BOARD_SPHERE_BOTTOM * scale,
        radius: BOARD_SPHERE_RADIUS * scale,
      },
    }
  }

  const height = footer.offsetTop - spacing.gap
  const regionTop = header.offsetTop + header.offsetHeight + spacing.gap
  const radius = Math.min(
    (height - regionTop) / 2 / STACK_SPHERE_REACH,
    screen.width * STACK_SPHERE_WIDTH_SHARE,
  )

  return {
    canvas: { x: 0, y: 0, width: screen.width, height },
    sphere: {
      x: screen.width - (BOARD_SPHERE_RIGHT / BOARD_SPHERE_RADIUS) * radius,
      y: (regionTop + height) / 2,
      radius,
    },
  }
}

function mean(levels: readonly number[]): number {
  return levels.reduce((sum, level) => sum + level, 0) / levels.length
}

function wireframePaths(
  levels: readonly number[],
  time: number,
  sphere: Sphere,
  speeds: Speeds,
): Path2D[] {
  const energy = mean(levels)
  const swing = energy * WOBBLE_GAIN
  const spin = time * speeds.spin
  const paths = DEPTH_STROKES.map(() => new Path2D())

  function project(latitude: number, longitude: number): ProjectedPoint {
    const x = Math.cos(longitude) * Math.cos(latitude)
    const y = Math.sin(latitude)
    const z = Math.sin(longitude) * Math.cos(latitude)
    const magnitude =
      BASE_MAGNITUDE +
      energy * ENERGY_GAIN +
      swing *
        Math.sin(2.1 * x + time * speeds.wobbleX) *
        Math.sin(1.7 * y + time * speeds.wobbleY) *
        Math.sin(1.9 * z + time * speeds.wobbleZ + 1)
    const rotatedX = (x * Math.cos(spin) + z * Math.sin(spin)) * magnitude
    const rotatedZ = (-x * Math.sin(spin) + z * Math.cos(spin)) * magnitude
    const tiltedY = y * magnitude * Math.cos(TILT) - rotatedZ * Math.sin(TILT)
    const tiltedZ = y * magnitude * Math.sin(TILT) + rotatedZ * Math.cos(TILT)
    const perspective = CAMERA_DISTANCE / (CAMERA_DISTANCE - tiltedZ)

    return [
      sphere.x + rotatedX * sphere.radius * perspective,
      sphere.y + tiltedY * sphere.radius * perspective,
      tiltedZ,
    ]
  }

  function addSegment(from: ProjectedPoint, to: ProjectedPoint): void {
    const depth = ((from[2] + to[2]) / 2 + DEPTH_RANGE) / (2 * DEPTH_RANGE)
    const bucket = clamp(Math.floor(depth * DEPTH_STROKES.length), 0, DEPTH_STROKES.length - 1)

    paths[bucket].moveTo(from[0], from[1])
    paths[bucket].lineTo(to[0], to[1])
  }

  for (let ring = 1; ring < RING_COUNT; ring++) {
    const latitude = -Math.PI / 2 + (ring * Math.PI) / RING_COUNT
    let previous = project(latitude, 0)

    for (let segment = 1; segment <= RING_SEGMENTS; segment++) {
      const next = project(latitude, (segment * 2 * Math.PI) / RING_SEGMENTS)

      addSegment(previous, next)
      previous = next
    }
  }

  for (let meridian = 0; meridian < MERIDIAN_COUNT; meridian++) {
    const longitude = (meridian * 2 * Math.PI) / MERIDIAN_COUNT
    let previous = project(-Math.PI / 2, longitude)

    for (let segment = 1; segment <= MERIDIAN_SEGMENTS; segment++) {
      const next = project(-Math.PI / 2 + (segment * Math.PI) / MERIDIAN_SEGMENTS, longitude)

      addSegment(previous, next)
      previous = next
    }
  }

  return paths
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const titleElement = byId('title')
  const progress = byId('progress')
  const canvas = byId<HTMLCanvasElement>('wireframe')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)

  const spacing = readSpacing(screenElement, byId('cover'))

  applyColumns(screenElement, screen, spacing)
  Renderer.writeTrackLabels(context)

  await loadCover(byId<HTMLImageElement>('cover-image'), context.properties.cover)
  await document.fonts.ready

  const titleLimit = titleMaximumHeight(screen, progress, spacing)

  shrinkFont(
    titleElement,
    TITLE_MINIMUM_SIZE,
    TITLE_STEP,
    () => titleElement.offsetHeight > titleLimit,
  )

  const layout = layoutFor(screen, byId('header'), byId('footer'), spacing)
  const sphere: Sphere = {
    x: layout.sphere.x - layout.canvas.x,
    y: layout.sphere.y - layout.canvas.y,
    radius: layout.sphere.radius,
  }

  canvas.style.left = `${layout.canvas.x}px`
  canvas.style.top = `${layout.canvas.y}px`
  canvas.width = Math.round(layout.canvas.width)
  canvas.height = Math.round(layout.canvas.height)

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentPalette = readOnStyleChange(screenElement, () => readColors(probe, COLOR_TOKENS))
  const speeds: Speeds = {
    spin: loopedSpeed(SPIN_SPEED, context),
    wobbleX: loopedSpeed(WOBBLE_SPEED_X, context),
    wobbleY: loopedSpeed(WOBBLE_SPEED_Y, context),
    wobbleZ: loopedSpeed(WOBBLE_SPEED_Z, context),
  }

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)

    const paths = wireframePaths(context.levelsAt(time, BAND_COUNT), time, sphere, speeds)

    canvasContext.strokeStyle = currentPalette().highlight
    canvasContext.lineCap = 'round'

    DEPTH_STROKES.forEach((stroke, index) => {
      canvasContext.globalAlpha = stroke.opacity
      canvasContext.lineWidth = stroke.width
      canvasContext.stroke(paths[index])
    })

    canvasContext.globalAlpha = 1
  })
}

void main()
