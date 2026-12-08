import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { banner, hashText, needsInstall, satisfiesMinimum } from './preflight.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const minimum = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).engines.node
const stamp = join(root, 'node_modules', '.package-lock.sha256')

if (!satisfiesMinimum(process.version, minimum)) {
  console.error(
    banner(`Playlister needs Node.js ${minimum}, but this is Node.js ${process.version}.`, [
      'Install a newer Node.js and run `model-compose up` again.',
      'A failed build leaves the last good editor/dist/ and templates/dist/ in place.',
    ]),
  )
  process.exit(1)
}

const lockHash = hashText(readFileSync(join(root, 'package-lock.json')))
const installedHash = existsSync(stamp) ? readFileSync(stamp, 'utf8') : null

if (!needsInstall(lockHash, installedHash)) {
  console.log('Packages match package-lock.json.')
  process.exit(0)
}

try {
  execSync('npm ci', { cwd: root, stdio: 'inherit' })
} catch {
  console.error(
    banner('`npm ci` failed.', [
      'Fix the error above and run `model-compose up` again.',
      'A failed build leaves the last good editor/dist/ and templates/dist/ in place.',
    ]),
  )
  process.exit(1)
}

writeFileSync(stamp, `${lockHash}\n`)
