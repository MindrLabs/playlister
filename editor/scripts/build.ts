import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'

import { TEMPLATE_DIST_ROOT } from '@playlister/templates/vite'

import { buildWorkspace } from '../../scripts/dist.ts'

const projectRoot = resolve(import.meta.dirname, '..')

async function buildApp(staging: string): Promise<void> {
  await build({
    root: projectRoot,
    build: { outDir: staging, emptyOutDir: true },
  })
}

async function copyTemplates(staging: string): Promise<void> {
  await cp(TEMPLATE_DIST_ROOT, resolve(staging, 'templates'), { recursive: true })
}

await buildWorkspace('editor', resolve(projectRoot, 'dist'), async (staging) => {
  await buildApp(staging)
  await copyTemplates(staging)
})
