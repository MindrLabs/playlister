import { expect, test, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

import { STYLE_BAND_COUNTS, type StyleKey } from '../src/shared/constants.ts'
import type { RendererProperties } from '../src/common.ts'

const STYLES = Object.keys(STYLE_BAND_COUNTS) as StyleKey[]

const BAND_COUNT = Math.max(...Object.values(STYLE_BAND_COUNTS))
const FRAME_RATE = 30
const DURATION = 3

function buildFrames(): number[][] {
  return Array.from({ length: FRAME_RATE * DURATION }, (_, frame) =>
    Array.from(
      { length: BAND_COUNT },
      (_, band) => Math.abs(Math.sin(frame * 0.21 + band * 0.37)) * Math.pow(0.97, band),
    ),
  )
}

const FIXTURE: RendererProperties = {
  title: 'Midnight Drive 밤하늘',
  artist: 'The Night Owls',
  trackIndex: 3,
  colors: { primary: '#2f6f9f', secondary: '#dfe8ef', accent: '#f2a33a', text: '#14202b' },
  spectrum: {
    frames: buildFrames(),
    frameRate: FRAME_RATE,
    bandCount: BAND_COUNT,
    duration: DURATION,
  },
  width: 1280,
  height: 720,
}

function baselineFixture(style: StyleKey): RendererProperties {
  const bandCount = STYLE_BAND_COUNTS[style]

  return {
    ...FIXTURE,
    title: '밤하늘 Drive',
    artist: 'The Night Owls',
    spectrum: {
      ...FIXTURE.spectrum,
      frames: buildFrames().map((frame) => frame.slice(0, bandCount)),
      bandCount,
    },
  }
}

function builtUrl(style: string): string {
  return pathToFileURL(resolve(import.meta.dirname, '..', 'dist', `${style}.html`)).href
}

async function openTemplate(
  page: Page,
  url: string,
  properties: RendererProperties = FIXTURE,
): Promise<void> {
  await page.addInitScript((injectedProperties) => {
    window.__renderer = { properties: injectedProperties }
  }, properties)
  await page.goto(url)
  await page.waitForFunction(() => window.__renderer?.ready === true)
  await page.evaluate(() => document.fonts.ready)
}

for (const style of STYLES) {
  test.describe(style, () => {
    test('loads from file without network and renders frame zero', async ({ page }) => {
      const requested: string[] = []
      const errors: string[] = []

      page.on('request', (request) => {
        if (!request.url().startsWith('data:')) requested.push(request.url())
      })

      page.on('pageerror', (error) => errors.push(error.message))

      await openTemplate(page, builtUrl(style))

      expect(await page.evaluate(() => typeof window.render)).toBe('function')
      await page.evaluate(() => window.render?.(0))

      expect(errors).toEqual([])
      expect(requested).toEqual([builtUrl(style)])
    })

    test('matches the frame zero baseline at 1280x720', async ({ page }) => {
      await openTemplate(page, builtUrl(style), baselineFixture(style))
      await page.evaluate(() => window.render?.(0))

      await expect(page).toHaveScreenshot(`${style}-frame-0.png`, { fullPage: false })
    })
  })
}
