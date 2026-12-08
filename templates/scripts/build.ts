import { resolve } from 'node:path'
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

import { buildWorkspace } from '../../scripts/dist.ts'
import {
  TEMPLATE_DIST_ROOT,
  TEMPLATE_SOURCE_ROOT,
  TEMPLATE_STYLES,
  templateOutputLayout,
} from '../plugins/templates.ts'

async function buildTemplates(staging: string): Promise<void> {
  for (const style of TEMPLATE_STYLES) {
    await build({
      root: TEMPLATE_SOURCE_ROOT,
      configFile: false,
      base: './',
      publicDir: false,
      logLevel: 'warn',
      plugins: [viteSingleFile(), templateOutputLayout()],
      build: {
        outDir: staging,
        emptyOutDir: false,
        assetsInlineLimit: Number.MAX_SAFE_INTEGER,
        cssCodeSplit: false,
        rollupOptions: {
          input: resolve(TEMPLATE_SOURCE_ROOT, style, 'index.html'),
        },
      },
    })
  }
}

await buildWorkspace('templates', TEMPLATE_DIST_ROOT, buildTemplates)
