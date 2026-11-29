// Basic device metadata for a sample's `device` block (user_agent, platform).
// Not used by the UI yet; sample submission (#10) will attach it.

type NavigatorWithUaData = Navigator & { userAgentData?: { platform?: string } }

export function deviceInfo(): { user_agent: string | null; platform: string | null } {
  const nav = navigator as NavigatorWithUaData
  return {
    user_agent: nav.userAgent || null,
    platform: nav.userAgentData?.platform || nav.platform || null,
  }
}
