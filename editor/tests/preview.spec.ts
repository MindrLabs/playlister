import { expect, test } from '@playwright/test'

import type {} from '@playlister/templates/common'

import { STATE_STORAGE_KEY, type PersistedState } from '../src/lib/persistence.ts'
import { createTrack, field } from '../src/lib/track.ts'

const PERSISTED: PersistedState = {
  settings: { style: 'orbital', ratio: '16:9', width: 1280, height: 720, fps: 30 },
  nextId: 2,
  tracks: [
    {
      ...createTrack('t1'),
      title: field('Midnight Drive'),
      artist: field('The Night Owls'),
    },
  ],
}

test('the preview frame loads the style template and the template signals ready', async ({
  page,
}) => {
  await page.addInitScript(([key, state]) => localStorage.setItem(key, state), [
    STATE_STORAGE_KEY,
    JSON.stringify(PERSISTED),
  ] as const)

  await page.route('**/api/**', (route) => route.fulfill({ status: 404, body: '' }))

  await page.goto('/')

  const frameElement = page.locator('iframe.preview-frame')

  await expect(frameElement).toHaveAttribute('src', '/templates/orbital.html')

  const frame = page.frameLocator('iframe.preview-frame')

  await expect(frame.locator('#screen')).toBeAttached()
  await expect
    .poll(() =>
      frameElement.evaluate(
        (element) => (element as HTMLIFrameElement).contentWindow?.__renderer?.ready ?? false,
      ),
    )
    .toBe(true)
})
