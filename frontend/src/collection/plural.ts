const rules = new Intl.PluralRules('pl')

/** Picks the Polish noun form for a count: forms are [one, few, many]. */
export function pluralPl(n: number, forms: readonly [string, string, string]): string {
  const category = rules.select(n)
  if (category === 'one') return forms[0]
  if (category === 'few') return forms[1]
  return forms[2]
}
