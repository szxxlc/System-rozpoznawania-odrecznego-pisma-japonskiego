import { generateUuid } from './writer'

export const SESSION_KEY = 'momo.session.v1'

let memory: string | null = null

/** One session = one browser tab: the id lives in sessionStorage (in memory when that is blocked). */
export function getSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY)
    if (!id) {
      id = generateUuid()
      sessionStorage.setItem(SESSION_KEY, id)
    }
    return id
  } catch {
    memory ??= generateUuid()
    return memory
  }
}
