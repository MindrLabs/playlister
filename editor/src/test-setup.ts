import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= FakeResizeObserver

Object.defineProperty(navigator, 'languages', { configurable: true, value: ['ko-KR'] })
Object.defineProperty(navigator, 'language', { configurable: true, value: 'ko-KR' })

afterEach(() => {
  cleanup()
  localStorage.clear()
})
