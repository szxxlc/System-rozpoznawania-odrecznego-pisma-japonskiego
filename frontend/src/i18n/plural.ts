import type { Lang } from './language'

/** Noun forms per language: Polish needs one/few/many, English one/other. */
export type PluralForms = {
  pl: { one: string; few: string; many: string }
  en: { one: string; other: string }
}

/** Picks the noun form for a count with the language's plural rules (Intl.PluralRules). */
export function plural<L extends Lang>(lang: L, n: number, forms: PluralForms[L]): string {
  const category = new Intl.PluralRules(lang).select(n)
  const byCategory = forms as Record<string, string>
  // Polish "other" (fractions) reads like "many"; every language has a catch-all form
  return byCategory[category] ?? byCategory.many ?? byCategory.other
}
