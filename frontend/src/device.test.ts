import { describe, expect, it } from 'vitest'
import { deviceInfo } from './device'

describe('deviceInfo', () => {
  it('returns strings or null', () => {
    const { user_agent, platform } = deviceInfo()
    expect(user_agent === null || typeof user_agent === 'string').toBe(true)
    expect(platform === null || typeof platform === 'string').toBe(true)
    expect(user_agent).toBe(navigator.userAgent || null)
  })
})
