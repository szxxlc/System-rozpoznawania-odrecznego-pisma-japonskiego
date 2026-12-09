import { useState } from 'react'

export const SPEEDS = [1, 2, 4] as const
export type Speed = (typeof SPEEDS)[number]

const SPEED_KEY = 'momo.reviewer.speed.v1'
let memorySpeed: Speed = 1

const isSpeed = (value: number): value is Speed => (SPEEDS as readonly number[]).includes(value)

// localStorage can be blocked: keep the choice in memory then.
export function getSpeed(): Speed {
  try {
    const stored = Number(localStorage.getItem(SPEED_KEY))
    return isSpeed(stored) ? stored : 1
  } catch {
    return memorySpeed
  }
}

export function setSpeed(speed: Speed): void {
  memorySpeed = speed
  try {
    localStorage.setItem(SPEED_KEY, String(speed))
  } catch {
    // memory fallback above
  }
}

/** Replay speed remembered between visits. */
export function useReplaySpeed(): [Speed, (speed: Speed) => void] {
  const [speed, setState] = useState(getSpeed)
  return [
    speed,
    (next) => {
      setSpeed(next)
      setState(next)
    },
  ]
}
