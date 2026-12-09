import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { LANG_KEY } from './i18n/language'

// jsdom has no canvas: its getContext() logs a "Not implemented" error with a stack trace on every call,
// which is slow and noisy. Return null silently, as an unsupported browser would.
HTMLCanvasElement.prototype.getContext = () => null

afterEach(() => {
  cleanup()
  localStorage.removeItem(LANG_KEY)
  document.documentElement.removeAttribute('lang')
  vi.unstubAllGlobals()
})
