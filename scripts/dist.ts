import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { banner } from './preflight.mjs'

export interface BuildDirectories {
  target: string
  staging: string
  backup: string
}

async function remove(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true })
}

export async function replaceDirectory({ target, staging, backup }: BuildDirectories) {
  await remove(backup)
  await mkdir(dirname(backup), { recursive: true })

  const hadTarget = existsSync(target)

  if (hadTarget) await rename(target, backup)

  try {
    await rename(staging, target)
  } catch (error) {
    if (hadTarget) await rename(backup, target)

    throw error
  }

  await remove(backup)
}

export async function buildAndReplace(
  directories: BuildDirectories,
  build: (staging: string) => Promise<void>,
): Promise<void> {
  await remove(directories.staging)

  try {
    await build(directories.staging)
    await replaceDirectory(directories)
  } finally {
    await remove(directories.staging)
  }
}

export async function buildWorkspace(
  workspace: string,
  target: string,
  build: (staging: string) => Promise<void>,
): Promise<void> {
  const cache = resolve(import.meta.dirname, '../node_modules/.cache', workspace)

  try {
    await buildAndReplace(
      {
        target,
        staging: resolve(cache, 'dist-build'),
        backup: resolve(cache, 'dist-previous'),
      },
      build,
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    console.error(
      banner(`The ${workspace} build failed, so ${workspace}/dist/ keeps its previous build.`, [
        'Fix the error above and run `npm run build`, or restart `model-compose up`.',
      ]),
    )
    process.exit(1)
  }
}
