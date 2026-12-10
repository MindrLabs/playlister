import { execFileSync, execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { banner, hashText, needsInstall, readStamp, satisfiesMinimum } from './preflight.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const minimum = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).engines.node
const lockStamp = join(root, 'node_modules', '.package-lock.sha256')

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
const installedHash = readStamp(lockStamp)

if (!needsInstall(lockHash, installedHash)) {
  console.log('Packages match package-lock.json.')
} else {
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

  writeFileSync(lockStamp, `${lockHash}\n`)
}

const python = process.env.PYTHON || 'python'
const requirementsHash = hashText(readFileSync(join(root, 'requirements.txt')))

try {
  const pythonPrefix = execFileSync(python, ['-c', 'import sys; print(sys.prefix)'], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
  const requirementsStamp = join(
    root,
    'node_modules',
    `.requirements-${hashText(pythonPrefix).slice(0, 16)}.sha256`,
  )

  if (!needsInstall(requirementsHash, readStamp(requirementsStamp))) {
    console.log('Python packages match requirements.txt.')
  } else {
    execFileSync(
      python,
      ['-m', 'pip', 'install', '--require-virtualenv', '-r', 'requirements.txt'],
      { cwd: root, stdio: 'inherit' },
    )
    writeFileSync(requirementsStamp, `${requirementsHash}\n`)
  }

  execFileSync(python, ['-m', 'playwright', 'install', 'chromium'], { cwd: root, stdio: 'inherit' })
} catch (error) {
  console.error(
    banner('Installing the Python packages or Chromium failed.', [
      error.message.split('\n')[0],
      'Fix the error and run `model-compose up` again.',
      `Set PYTHON in .env if ${python} is not the interpreter that runs Playlister.`,
      'PYTHON must point to a virtual environment, such as ./.venv/Scripts/python.exe.',
    ]),
  )
  process.exit(1)
}
