import { activeClasses, type KanaClass } from './classes'

/** Uniformly random active class, never the one given as `previous`. */
export function drawClass(previous: KanaClass | null, random: () => number = Math.random): KanaClass {
  const pool = activeClasses.filter((c) => c.id !== previous?.id)
  return pool[Math.floor(random() * pool.length)]
}
