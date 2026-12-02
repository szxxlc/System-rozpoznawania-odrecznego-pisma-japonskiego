/** Number of hex digits of writer_id that make up the participant code (see docs/kontrakt-danych.md). */
const CODE_DIGITS = 12

/** Participant code for display: the first 12 hex digits of writer_id, uppercase, as XXXX-XXXX-XXXX. */
export function formatCode(writerId: string): string {
  const digits = writerId.replace(/-/g, '').slice(0, CODE_DIGITS).toUpperCase()
  return digits.match(/.{1,4}/g)?.join('-') ?? ''
}

/** Typed code to 12 lowercase hex digits (case, hyphens and spaces ignored); null when it is not a valid code. */
export function normalizeCode(input: string): string | null {
  const digits = input.replace(/[-\s]/g, '').toLowerCase()
  return new RegExp(`^[0-9a-f]{${CODE_DIGITS}}$`).test(digits) ? digits : null
}
