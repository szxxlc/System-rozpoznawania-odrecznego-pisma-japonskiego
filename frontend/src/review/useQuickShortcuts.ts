import { useEffect, useRef } from 'react'
import { SPEEDS, type Speed } from './replaySpeed'

export type QuickActions = {
  ok: () => void
  reject: () => void
  other: () => void
  undo: () => void
  replay: () => void
  setSpeed: (speed: Speed) => void
}

/** Shown on the page; keep in sync with `actionFor`. */
export const SHORTCUT_HELP: [keys: string, action: string][] = [
  ['→ lub Enter', 'OK'],
  ['← lub Backspace', 'Odrzuć'],
  ['I', 'Inny znak'],
  ['Z', 'Cofnij'],
  ['Spacja', 'Odtwórz ponownie'],
  ['1 / 2 / 4', 'Tempo odtwarzania'],
]

function actionFor(key: string, actions: QuickActions): (() => void) | undefined {
  switch (key) {
    case 'ArrowRight':
    case 'Enter':
      return actions.ok
    case 'ArrowLeft':
    case 'Backspace':
      return actions.reject
    case 'i':
    case 'I':
      return actions.other
    case 'z':
    case 'Z':
      return actions.undo
    case ' ':
      return actions.replay
  }
  const speed = Number(key)
  return (SPEEDS as readonly number[]).includes(speed) ? () => actions.setSpeed(speed as Speed) : undefined
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)

/** Keyboard shortcuts of the quick review; off while `enabled` is false and while typing in a field. */
export function useQuickShortcuts(actions: QuickActions, enabled: boolean) {
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTyping(event.target)) return
      const action = actionFor(event.key, latest.current)
      if (!action) return
      event.preventDefault() // also keeps a focused button from being "clicked" a second time by Enter/Space
      action()
    }
    // A button reacts to Space on key release: swallow it, the shortcut already ran on key press.
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ' && !isTyping(event.target)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [enabled])
}
