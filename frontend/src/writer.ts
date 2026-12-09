import { useSyncExternalStore } from 'react'
import { consentVersion } from './consent'
import { isLang, type Lang } from './i18n/language'
import type { HandwritingSample } from './types/sample'

export type WriterInfo = Required<NonNullable<HandwritingSample['writer_info']>>
export type Handedness = NonNullable<WriterInfo['handedness']>
export type JapaneseLevel = NonNullable<WriterInfo['japanese_level']>

export type Writer = {
  writer_id: string
  consent_version: string
  accepted_at: string
  // Language of the consent text shown when it was accepted (absent on records saved before it was kept).
  consent_language?: Lang
  // True once the server confirmed this consent (POST /api/consents); records saved earlier lack it.
  consent_recorded: boolean
  writer_info: WriterInfo | null
}

export const STORAGE_KEY = 'momo.writer.v1'

let memory: Writer | null = null
let persistent = true
const listeners = new Set<() => void>()
// useSyncExternalStore needs a stable snapshot; cache the parsed record until storage changes.
let cache: { raw: string | null; value: Writer | null } | null = null

function notify() {
  cache = null
  listeners.forEach((l) => l())
}

function read(): Writer | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    persistent = true
    if (cache && cache.raw === raw) return cache.value
    let value: Writer | null = null
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed.writer_id === 'string' && typeof parsed.consent_version === 'string') {
          value = {
            ...parsed,
            consent_recorded: parsed.consent_recorded === true,
            consent_language: isLang(parsed.consent_language) ? parsed.consent_language : undefined,
          } as Writer
        }
      } catch {
        // corrupt value: treat as none
      }
    }
    cache = { raw, value }
    return value
  } catch {
    persistent = false
    return memory
  }
}

function write(writer: Writer | null) {
  try {
    if (writer) localStorage.setItem(STORAGE_KEY, JSON.stringify(writer))
    else localStorage.removeItem(STORAGE_KEY)
    persistent = true
  } catch {
    persistent = false
    memory = writer
  }
  notify()
}

/** UUID v4 (lowercase) from crypto.getRandomValues; crypto.randomUUID needs a secure context. */
export function generateUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function getWriter(): Writer | null {
  return read()
}

export function hasValidConsent(): boolean {
  return getWriter()?.consent_version === consentVersion
}

/** False when the browser refuses to store data (the consent then lasts for this tab only). */
export function isPersistent(): boolean {
  read()
  return persistent
}

/**
 * Accepts the consent on this device in the language of the text the participant saw; `writerId` continues as a
 * writer found by participant code.
 */
export function acceptConsent(writerInfo: WriterInfo | null, language: Lang, writerId?: string): Writer {
  const writer: Writer = {
    writer_id: writerId ?? getWriter()?.writer_id ?? generateUuid(),
    consent_version: consentVersion,
    accepted_at: new Date().toISOString(),
    consent_language: language,
    consent_recorded: false,
    writer_info: writerInfo,
  }
  write(writer)
  return writer
}

/** Remembers whether the server holds the current consent (a failed or rejected recording resets it). */
export function setConsentRecorded(recorded: boolean): void {
  const writer = getWriter()
  if (writer) write({ ...writer, consent_recorded: recorded })
}

/** Forgets the writer; the next acceptance gets a new writer_id. */
export function withdrawConsent(): void {
  memory = null
  write(null)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useWriter(): Writer | null {
  return useSyncExternalStore(subscribe, getWriter)
}
