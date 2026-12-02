export const REPETITION_OPTIONS = [1, 2, 3] as const

/** Number of repetitions from the `?powtorzenia=N` link parameter; anything but 1, 2 or 3 means 1. */
export function parseRepetitions(value: string | null): number {
  const n = Number(value)
  return (REPETITION_OPTIONS as readonly number[]).includes(n) ? n : 1
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * Order of a collection series: `repetitions` rounds, each an independent shuffle of every class (Fisher-Yates),
 * so each class appears once per round. The same class never directly follows itself across a round boundary.
 * In the first round, classes the writer has not written yet (not in `written`) come first, each group shuffled.
 */
export function planSeries(
  classIds: readonly number[],
  repetitions: number,
  random: () => number = Math.random,
  written: ReadonlySet<number> = new Set(),
): number[] {
  const plan: number[] = []
  for (let round = 0; round < repetitions; round++) {
    const ids =
      round === 0
        ? [
            ...shuffle(classIds.filter((id) => !written.has(id)), random),
            ...shuffle(classIds.filter((id) => written.has(id)), random),
          ]
        : shuffle(classIds, random)
    if (ids.length > 1 && ids[0] === plan.at(-1)) [ids[0], ids[1]] = [ids[1], ids[0]]
    plan.push(...ids)
  }
  return plan
}
