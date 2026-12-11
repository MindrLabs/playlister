import { STYLE_BAND_COUNTS } from '../shared/constants.ts'
import { Renderer, type RenderContext } from '../common.ts'
import {
  byId,
  context2d,
  hash,
  loopedSpeed,
  readColors,
  readLength,
  readOnStyleChange,
} from '../helpers.ts'

interface TileLayout {
  width: number
  height: number
  cell: number
  size: number
  columns: number
  rows: number
  marginX: number
  marginY: number
  top: number
}

interface Speeds {
  x: number
  detailX: number
  y: number
}

type Point = readonly [number, number]

const BAND_COUNT = STYLE_BAND_COUNTS.rippled
const COLOR_TOKENS = ['brand-soft', 'brand', 'ink', 'ground'] as const

type Palette = Record<(typeof COLOR_TOKENS)[number], string>

const BOARD_TILE_SIZE = 128
const BOARD_COLUMNS = 9
const BOARD_ROWS = 4
const CANVAS_PADDING = 2
const GRID_STROKE_WIDTH = 3

const PIECE_ORDER = [2, 3, 0, 1]
const PIECE_SCALE = 4.6

const ORIGIN_SPEED_X = 0.23
const ORIGIN_DETAIL_SPEED_X = 0.61
const ORIGIN_SPEED_Y = 0.19

function tileLayout(
  width: number,
  height: number,
  headerHeight: number,
  margin: number,
  headerGap: number,
): TileLayout {
  const columns = Math.max(1, Math.round((width - 2 * margin) / BOARD_TILE_SIZE))
  const cell = (width - 2 * margin) / (columns * 2)
  const marginY = (height - Math.floor((height - 2 * margin) / cell) * cell) / 2
  const size = cell * 2
  const rows = Math.max(1, Math.floor((height - 2 * marginY - headerHeight - headerGap) / size))

  return {
    width,
    height,
    cell,
    size,
    columns,
    rows,
    marginX: margin,
    marginY,
    top: height - marginY - rows * size,
  }
}

function latticePath(layout: TileLayout): string {
  const { width, height, cell } = layout
  const offsetX = layout.marginX % cell
  const offsetY = layout.marginY % cell
  const reach = Math.ceil((width + height) / cell) * cell
  let path = ''

  for (let x = offsetX; x <= width; x += cell) path += `M${x} 0V${height}`
  for (let y = offsetY; y <= height; y += cell) path += `M0 ${y}H${width}`

  for (let shift = -reach; shift <= reach; shift += cell) {
    const falling = offsetX - offsetY + shift
    const rising = offsetX + offsetY + shift

    path += `M${falling} 0L${falling + height} ${height}M${rising} 0L${rising - height} ${height}`
  }

  return path
}

function tileHash(x: number, y: number): number {
  return hash(x * 127.1 + y * 311.7)
}

function energyReader(context: RenderContext, time: number): (delay: number) => number {
  const memo = new Map<string, number>()

  return (delay) => {
    const key = delay.toFixed(2)
    const cached = memo.get(key)

    if (cached !== undefined) return cached

    const delayed = time - delay
    const [bass, mid] = context.levelsAt(
      context.isEngineDriven
        ? Math.max(0, delayed)
        : (delayed + context.duration) % context.duration,
      BAND_COUNT,
    )
    const energy = bass * 0.7 + mid * 0.3

    memo.set(key, energy)

    return energy
  }
}

function addTriangle(path: Path2D, from: Point, to: Point, center: Point): void {
  path.moveTo(from[0], from[1])
  path.lineTo(to[0], to[1])
  path.lineTo(center[0], center[1])
  path.closePath()
}

function drawTiles(
  canvasContext: CanvasRenderingContext2D,
  layout: TileLayout,
  energyAt: (delay: number) => number,
  time: number,
  palette: Palette,
  speeds: Speeds,
): void {
  const { columns, rows, size, marginX, top } = layout
  const lit = new Path2D()
  const soft = new Path2D()
  const peak = new Path2D()
  const grid = new Path2D()

  const originX =
    (columns - 1) / 2 +
    (Math.sin(time * speeds.x) * 3.1 + Math.sin(time * speeds.detailX + 1.3) * 0.9) *
      (columns / BOARD_COLUMNS)
  const originY = (rows - 1) / 2 + Math.cos(time * speeds.y) * 1.3 * (rows / BOARD_ROWS)

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const distance = Math.hypot(column - originX, (row - originY) * 1.2)
      const delay = Math.round((distance * 0.14 + tileHash(column, row) * 0.32) * 20) / 20
      const level =
        energyAt(delay) *
        Math.max(0.1, 1 - distance * 0.06) *
        (0.75 + tileHash(row + 7, column) * 0.4)
      const x = marginX + column * size
      const y = top + row * size
      const center: Point = [x + size / 2, y + size / 2]
      const corners: [Point, Point][] = [
        [
          [x, y + size],
          [x + size, y + size],
        ],
        [
          [x, y],
          [x, y + size],
        ],
        [
          [x + size, y + size],
          [x + size, y],
        ],
        [
          [x + size, y],
          [x, y],
        ],
      ]
      const count = Math.round(level * PIECE_SCALE)
      const turn = Math.floor(tileHash(row + 3, column + 11) * 4)

      PIECE_ORDER.forEach((base, index) => {
        const [from, to] = corners[(base + turn) % 4]

        if (index < count - 1) addTriangle(lit, from, to, center)
        else if (index === count - 1) addTriangle(peak, from, to, center)
        else if (index === count) addTriangle(soft, from, to, center)
      })

      grid.moveTo(x, y)
      grid.lineTo(x + size, y + size)
      grid.moveTo(x + size, y)
      grid.lineTo(x, y + size)
    }
  }

  canvasContext.fillStyle = palette['brand-soft']
  canvasContext.fill(soft)
  canvasContext.fillStyle = palette.brand
  canvasContext.fill(lit)
  canvasContext.fillStyle = palette.ink
  canvasContext.fill(peak)
  canvasContext.strokeStyle = palette.ground
  canvasContext.lineWidth = GRID_STROKE_WIDTH
  canvasContext.stroke(grid)
}

function placeLattice(lattice: SVGSVGElement, path: SVGPathElement, layout: TileLayout): void {
  lattice.setAttribute('width', String(layout.width))
  lattice.setAttribute('height', String(layout.height))
  lattice.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`)
  path.setAttribute('d', latticePath(layout))
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({ bandCount: BAND_COUNT })

  const screenElement = byId('screen')
  const probe = byId('probe')
  const headerElement = byId('header')
  const canvas = byId<HTMLCanvasElement>('tiles')
  const canvasContext = context2d(canvas)

  const screen = Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)
  Renderer.writeTrackLabels(context)

  await document.fonts.ready

  Renderer.clampTrackLabels(context)

  const style = getComputedStyle(screenElement)
  const layout = tileLayout(
    screen.width,
    screen.height,
    headerElement.offsetHeight,
    readLength(style, '--space-16'),
    readLength(style, '--space-4'),
  )

  headerElement.style.top = `${layout.marginY}px`
  placeLattice(byId<SVGSVGElement>('lattice'), byId<SVGPathElement>('lattice-path'), layout)

  const canvasLeft = layout.marginX - CANVAS_PADDING
  const canvasTop = layout.top - CANVAS_PADDING

  canvas.style.left = `${canvasLeft}px`
  canvas.style.top = `${canvasTop}px`
  canvas.width = Math.ceil(layout.columns * layout.size + 2 * CANVAS_PADDING)
  canvas.height = Math.ceil(layout.rows * layout.size + 2 * CANVAS_PADDING)

  const canvasView = Renderer.superSample(canvas, screen.scale)
  const currentPalette = readOnStyleChange(screenElement, () => readColors(probe, COLOR_TOKENS))
  const speeds: Speeds = {
    x: loopedSpeed(ORIGIN_SPEED_X, context),
    detailX: loopedSpeed(ORIGIN_DETAIL_SPEED_X, context),
    y: loopedSpeed(ORIGIN_SPEED_Y, context),
  }

  Renderer.start(context, (time) => {
    canvasView.clear(canvasContext)
    canvasContext.translate(-canvasLeft, -canvasTop)

    drawTiles(canvasContext, layout, energyReader(context, time), time, currentPalette(), speeds)
  })
}

void main()
