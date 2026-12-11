import {
  DEFAULT_ARTIST,
  DEFAULT_RENDER_SETTINGS,
  DEFAULT_TITLE,
  DEFAULT_TRACK_COLORS,
  SCREEN_RATIOS,
  type ColorRole,
  type RatioKey,
} from './shared/constants.ts'
import { PREVIEW_MESSAGES } from './shared/preview-protocol.ts'
import { clamp, clampLines, formatTime, hash, normalizedBands, smoothstep } from './helpers.ts'

export type ColorRoles = Record<ColorRole, string>
export type ColorOverrides = Partial<Record<string, string | null>>

export interface SpectrumData {
  frames?: number[][]
  frameRate?: number
  bandCount?: number
  duration?: number
}

export interface RendererProperties {
  width?: number
  height?: number
  title?: string
  artist?: string
  trackIndex?: number
  cover?: string | null
  colors?: ColorOverrides | null
  spectrum?: SpectrumData
}

export interface RendererContract {
  properties?: RendererProperties
  duration?: number
  ready?: boolean
  rendered?: (time: number) => void
}

export interface TemplateMock {
  title?: string
  artist?: string
  trackIndex?: number
  cover?: string | null
  colors?: ColorOverrides | null
  bandCount?: number
  fps?: number
  duration?: number
}

export type HostedProperties = TemplateMock & { width?: number; height?: number }

export interface Screen {
  ratio: RatioKey
  width: number
  height: number
  scale: number
}

export interface Spectrum {
  duration: number
  fps: number
  bandCount: number
  frames: number[][]
  frameAt: (time: number) => number[] | null
  smoothedFrameAt: (time: number, seconds: number) => number[] | null
  levelsAt: (time: number, count: number) => number[]
  progressAt: (time: number) => number
}

export interface RenderContext extends Spectrum {
  isEngineDriven: boolean
  screen: Screen
  properties: RendererProperties
  title: string
  artist: string
  colors: ColorOverrides
}

export type DrawFrame = (time: number, context: RenderContext) => void

export interface SuperSampled {
  width: number
  height: number
  apply: (context: CanvasRenderingContext2D) => void
  clear: (context: CanvasRenderingContext2D) => void
}

declare global {
  interface Window {
    __renderer?: RendererContract
    render?: (time: number) => void
  }
}

const FALLBACK_RATIO = DEFAULT_RENDER_SETTINGS.ratio
const FALLBACK_FPS = DEFAULT_RENDER_SETTINGS.fps
const FALLBACK_DURATION_SECONDS = 60
const SMOOTHING_SECONDS = 0.5

const ROOT_FONT_DIVISOR = 45

const HOSTED_TRACK_KEYS = [
  'title',
  'artist',
  'trackIndex',
  'cover',
  'colors',
  'bandCount',
  'fps',
] as const satisfies readonly (keyof TemplateMock)[]

const RATIO_KEYS = Object.keys(SCREEN_RATIOS) as RatioKey[]

function positiveSize(value: unknown): number | null {
  const size = Number(value)

  return size > 0 ? size : null
}

function mergeColorRoles(...layers: (ColorOverrides | null | undefined)[]): ColorOverrides {
  const merged: ColorOverrides = { ...DEFAULT_TRACK_COLORS }

  for (const layer of layers) {
    for (const [role, value] of Object.entries(layer ?? {})) {
      if (value !== undefined) merged[role] = value
    }
  }

  return merged
}

function isFramed(): boolean {
  return window.parent !== window
}

function nearestRatioKey(aspect: number): RatioKey {
  let nearestRatio: RatioKey = FALLBACK_RATIO
  let nearestDistance = Infinity

  for (const ratio of RATIO_KEYS) {
    const screen = SCREEN_RATIOS[ratio]
    const distance = Math.abs(screen.width / screen.height - aspect)

    if (distance < nearestDistance) {
      nearestDistance = distance
      nearestRatio = ratio
    }
  }

  return nearestRatio
}

function pickScreen(outputWidth?: unknown, outputHeight?: unknown): Screen {
  const width = positiveSize(outputWidth)
  const height = positiveSize(outputHeight)
  const ratio = width && height ? nearestRatioKey(width / height) : FALLBACK_RATIO
  const logical = SCREEN_RATIOS[ratio]

  return {
    ratio,
    width: logical.width,
    height: logical.height,
    scale: width ? width / logical.width : 1,
  }
}

function sizeScreenToLogicalUnits(screenElement: HTMLElement, screen: Screen): void {
  const shortSide = Math.min(screen.width, screen.height)

  document.documentElement.style.fontSize = `${shortSide / ROOT_FONT_DIVISOR}px`

  screenElement.style.setProperty('--screen-width', `${screen.width}px`)
  screenElement.style.setProperty('--screen-height', `${screen.height}px`)
  screenElement.style.width = `${screen.width}px`
  screenElement.style.height = `${screen.height}px`
  screenElement.style.transformOrigin = '0 0'
  screenElement.setAttribute('data-ratio', screen.ratio)
}

function scaleScreenToOutputResolution(screenElement: HTMLElement, screen: Screen): void {
  for (const element of [document.documentElement, document.body]) {
    element.style.width = `${screen.width * screen.scale}px`
    element.style.height = `${screen.height * screen.scale}px`
    element.style.margin = '0'
    element.style.overflow = 'hidden'
  }

  screenElement.style.transform = `scale(${screen.scale})`
}

function createScreen(context: RenderContext): Screen {
  const screenElement = document.getElementById('screen')
  const screen = context.screen

  if (!screenElement) return screen

  sizeScreenToLogicalUnits(screenElement, screen)

  if (context.isEngineDriven) scaleScreenToOutputResolution(screenElement, screen)

  return screen
}

function loopedNoise(position: number, period: number): number {
  const cell = Math.floor(position)
  const fraction = position - cell
  const smoothed = smoothstep(fraction)
  const currentCell = ((cell % period) + period) % period
  const nextCell = (currentCell + 1) % period

  return hash(currentCell * 12.9898) * (1 - smoothed) + hash(nextCell * 12.9898) * smoothed
}

function bandNoise(band: number, position: number, period: number): number {
  return loopedNoise(position + band * 17.37, period)
}

function mockBandShape(band: number): number {
  return Math.pow(0.85, band) + 0.08
}

function buildMockSpectrum(
  bandCount: number,
  fps: number,
  duration: number,
): Required<SpectrumData> {
  const frames: number[][] = []

  const beatsPerLoop = Math.max(1, Math.round(duration / 0.5))
  const beatSeconds = duration / beatsPerLoop
  const swellCyclesPerLoop = Math.max(1, Math.round(duration / 18))
  const swellHz = swellCyclesPerLoop / duration
  const wobblePeriod = Math.max(4, Math.round(duration * 6))
  const flickerPeriod = Math.max(4, Math.round(duration * 26))
  const wobbleCellsPerSecond = wobblePeriod / duration
  const flickerCellsPerSecond = flickerPeriod / duration

  for (let frame = 0; frame < duration * fps; frame++) {
    const time = frame / fps
    const row: number[] = []

    const kickPhase = (time % beatSeconds) / beatSeconds
    const hatPhase = ((time + beatSeconds / 2) % beatSeconds) / beatSeconds
    const kick = Math.exp(-kickPhase * 9)
    const hat = Math.exp(-hatPhase * 14)
    const swell = 0.6 + 0.4 * (Math.sin(2 * Math.PI * swellHz * time) * 0.5 + 0.5)

    for (let band = 0; band < bandCount; band++) {
      const shape = mockBandShape(band)
      const kickPull = kick * Math.exp(-band / (bandCount * 0.3 + 1))
      const hatPull = hat * (1 - Math.exp(-band / (bandCount * 0.4 + 1))) * 0.6
      const wobble =
        (bandNoise(band, time * wobbleCellsPerSecond, wobblePeriod) - 0.5) * 0.35 * shape
      const flicker =
        (bandNoise(band, time * flickerCellsPerSecond + 500, flickerPeriod) - 0.5) * 0.12

      const level = shape * swell * (0.35 + 0.65 * (kickPull + hatPull)) + wobble + flicker

      row.push(clamp(level, 0, 1))
    }

    frames.push(row)
  }

  return { frames, frameRate: fps, bandCount, duration }
}

function hannWeight(offset: number, halfWidth: number): number {
  return 0.5 - 0.5 * Math.cos((Math.PI * (offset + halfWidth)) / halfWidth)
}

function readSpectrum(spectrum: SpectrumData, fallbackDuration?: number, loops = false): Spectrum {
  const frames = spectrum.frames ?? []
  const fps = spectrum.frameRate || FALLBACK_FPS
  const bandCount = spectrum.bandCount || (frames[0] ? frames[0].length : 0)
  const duration = spectrum.duration || fallbackDuration || FALLBACK_DURATION_SECONDS

  function frameIndexAt(time: number): number {
    return clamp(Math.round(time * fps), 0, frames.length - 1)
  }

  function frameAt(time: number): number[] | null {
    return frames.length ? frames[frameIndexAt(time)] : null
  }

  function smoothedFrameAt(time: number, seconds: number): number[] | null {
    if (!frames.length || bandCount === 0) return null

    const center = frameIndexAt(time)
    const halfWidth = Math.floor((fps * seconds) / 2)

    if (halfWidth < 1) return frames[center]

    const totals: number[] = new Array(bandCount).fill(0)
    let weightSum = 0

    for (let offset = -halfWidth; offset <= halfWidth; offset++) {
      const index = loops ? (center + offset + frames.length) % frames.length : center + offset

      if (index < 0 || index >= frames.length) continue

      const weight = hannWeight(offset, halfWidth)
      const frame = frames[index]

      for (let band = 0; band < bandCount; band++) totals[band] += (frame[band] || 0) * weight

      weightSum += weight
    }

    if (weightSum === 0) return frames[center]

    return totals.map((total) => total / weightSum)
  }

  function levelsAt(time: number, count: number): number[] {
    return normalizedBands(smoothedFrameAt(time, SMOOTHING_SECONDS), count)
  }

  function progressAt(time: number): number {
    return duration > 0 ? clamp(time / duration, 0, 1) : 0
  }

  return { duration, fps, bandCount, frames, frameAt, smoothedFrameAt, levelsAt, progressAt }
}

function synthesizeHostedProperties(mock: TemplateMock): RendererProperties {
  return {
    title: mock.title,
    artist: mock.artist,
    trackIndex: mock.trackIndex,
    cover: mock.cover,
    colors: mergeColorRoles(mock.colors),
    spectrum: buildMockSpectrum(
      mock.bandCount ?? 0,
      mock.fps || FALLBACK_FPS,
      mock.duration || FALLBACK_DURATION_SECONDS,
    ),
  }
}

function screenFor(properties: RendererProperties): Screen {
  return pickScreen(properties.width, properties.height)
}

function createContext(mock: TemplateMock = {}): RenderContext {
  const isEngineDriven = !!window.__renderer

  if (!window.__renderer) {
    window.__renderer = { properties: synthesizeHostedProperties(mock) }
  }

  const properties = window.__renderer.properties ?? {}

  return {
    isEngineDriven,
    screen: screenFor(properties),
    properties,
    title: properties.title || DEFAULT_TITLE,
    artist: properties.artist || DEFAULT_ARTIST,
    colors: mergeColorRoles(mock.colors, properties.colors),
    ...readSpectrum(properties.spectrum ?? {}, window.__renderer.duration, !isEngineDriven),
  }
}

function requestPropertiesFromHost(): Promise<HostedProperties | null> {
  if (!isFramed()) return Promise.resolve(null)

  return new Promise((resolve) => {
    function onMessage(event: MessageEvent): void {
      if (!event.data || event.data.type !== PREVIEW_MESSAGES.properties) return

      window.removeEventListener('message', onMessage)
      resolve(event.data.properties || {})
    }

    window.addEventListener('message', onMessage)
    window.parent.postMessage({ type: PREVIEW_MESSAGES.ready }, '*')
  })
}

function withHostedTrack(mock: TemplateMock, hosted: HostedProperties): TemplateMock {
  const merged: TemplateMock = { ...mock }

  for (const key of HOSTED_TRACK_KEYS) {
    if (key in hosted) Object.assign(merged, { [key]: hosted[key] })
  }

  return merged
}

async function createHostedContext(mock: TemplateMock = {}): Promise<RenderContext> {
  const hosted = await requestPropertiesFromHost()

  if (!hosted) return createContext(mock)

  const context = createContext(withHostedTrack(mock, hosted))

  if (hosted.width && hosted.height) {
    context.properties.width = hosted.width
    context.properties.height = hosted.height
    context.screen = pickScreen(hosted.width, hosted.height)
  }

  return context
}

function applyColors(element: HTMLElement, colors?: ColorOverrides | null): void {
  for (const [role, value] of Object.entries(colors ?? {})) {
    if (value != null) element.style.setProperty(`--${role}`, value)
  }
}

function superSample(canvas: HTMLCanvasElement, factor: number): SuperSampled {
  const width = canvas.width
  const height = canvas.height

  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  canvas.width = Math.round(width * factor)
  canvas.height = Math.round(height * factor)

  function apply(context: CanvasRenderingContext2D): void {
    context.setTransform(factor, 0, 0, factor, 0, 0)
  }

  function clear(context: CanvasRenderingContext2D): void {
    apply(context)
    context.clearRect(0, 0, width, height)
  }

  return { width, height, apply, clear }
}

function writeText(id: string, text: string): void {
  const element = document.getElementById(id)

  if (element) element.textContent = text
}

function writeTrackLabels(context: RenderContext): void {
  writeText('title', context.title)
  writeText('artist', context.artist)
  writeText('total-time', formatTime(context.duration))
  writeText('elapsed-time', formatTime(0))
}

function clampTrackLabels(context: RenderContext): void {
  const labels = [
    { element: document.getElementById('title'), text: context.title },
    { element: document.getElementById('artist'), text: context.artist },
  ].filter((label): label is { element: HTMLElement; text: string } => label.element !== null)

  for (const { element } of labels) element.style.width = getComputedStyle(element).width

  for (const { element, text } of labels) clampLines(element, text)
}

function centerBodyInViewport(): void {
  for (const element of [document.documentElement, document.body]) {
    element.style.width = '100%'
    element.style.height = '100%'
    element.style.overflow = 'hidden'
    element.style.background = 'transparent'
  }

  document.body.style.display = 'flex'
  document.body.style.alignItems = 'center'
  document.body.style.justifyContent = 'center'
}

function fitToWindow(screen: Screen): void {
  const screenElement = document.getElementById('screen')

  if (!screenElement) return

  centerBodyInViewport()

  screenElement.style.flex = '0 0 auto'
  screenElement.style.transformOrigin = 'center center'

  const scaleToFit = (): void => {
    const scale = Math.min(window.innerWidth / screen.width, window.innerHeight / screen.height)

    screenElement.style.transform = `scale(${scale})`
  }

  scaleToFit()
  window.addEventListener('resize', scaleToFit)
}

function publishRendererContract(render: (time: number) => void): RendererContract {
  const contract = window.__renderer ?? {}

  window.__renderer = contract
  window.render = render
  contract.ready = true

  return contract
}

function redrawOnHostColorChange(context: RenderContext, redraw: (time: number) => void): void {
  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== PREVIEW_MESSAGES.colors) return

    const screenElement = document.getElementById('screen')

    Object.assign(context.colors, event.data.colors ?? {})

    if (screenElement) applyColors(screenElement, context.colors)

    redraw(0)
  })
}

function playSelfDrivenLoop(context: RenderContext, seek: (time: number) => void): void {
  const startedAt = performance.now()

  function loop(now: number): void {
    seek(((now - startedAt) / 1000) % context.duration)
    requestAnimationFrame(loop)
  }

  loop(startedAt)
}

function start(context: RenderContext, draw: DrawFrame): void {
  const elapsed = document.getElementById('elapsed')
  const elapsedTime = document.getElementById('elapsed-time')

  function seek(time: number): void {
    if (elapsed) elapsed.style.width = `${(context.progressAt(time) * 100).toFixed(2)}%`

    if (elapsedTime) elapsedTime.textContent = formatTime(time)

    draw(time, context)

    if (context.isEngineDriven) window.__renderer?.rendered?.(time)
  }

  seek(0)
  publishRendererContract(seek)

  if (isFramed()) redrawOnHostColorChange(context, seek)

  if (!context.isEngineDriven) {
    fitToWindow(context.screen)
    playSelfDrivenLoop(context, seek)
  }
}

export const Renderer = {
  pickScreen,
  createScreen,
  createContext,
  createHostedContext,
  readSpectrum,
  buildMockSpectrum,
  applyColors,
  superSample,
  writeTrackLabels,
  clampTrackLabels,
  start,
}
