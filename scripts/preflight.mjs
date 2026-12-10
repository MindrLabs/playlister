import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const VERSION = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/

export function parseVersion(text) {
  const match = VERSION.exec(String(text))

  if (!match) return null

  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

export function satisfiesMinimum(version, minimum) {
  const current = parseVersion(version)
  const required = parseVersion(minimum)

  if (!current || !required) return false

  for (let index = 0; index < 3; index++) {
    if (current[index] !== required[index]) return current[index] > required[index]
  }

  return true
}

export function hashText(text) {
  return createHash('sha256').update(text).digest('hex')
}

export function readStamp(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

export function needsInstall(requiredHash, installedHash) {
  return installedHash == null || installedHash.trim() !== requiredHash
}

export function banner(title, lines = []) {
  const rule = '='.repeat(72)

  return ['', rule, `  ${title}`, ...lines.map((line) => `  ${line}`), rule, ''].join('\n')
}
