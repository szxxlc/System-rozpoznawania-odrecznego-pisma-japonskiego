// Downloads KanjiVG stroke order SVGs for all kana classes into public/kanjivg/.
// Files are written byte-for-byte unchanged (CC BY-SA 3.0, see public/kanjivg/README.md).
// File naming must stay in sync with strokeOrderFile() in src/classes.ts (checked by a test).
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const RELEASE = 'r20260714'
const BASE_URL = `https://raw.githubusercontent.com/KanjiVG/kanjivg/${RELEASE}/kanji/`
const classesUrl = new URL('../../shared/classes.json', import.meta.url)
const outDir = new URL('../public/kanjivg/', import.meta.url)

const { classes } = JSON.parse(await readFile(classesUrl, 'utf8'))
await mkdir(outDir, { recursive: true })

for (const { unicode } of classes) {
  // "U+3042" -> "03042.svg"
  const file = `${unicode.slice(2).toLowerCase().padStart(5, '0')}.svg`
  const response = await fetch(BASE_URL + file)
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`)
  await writeFile(new URL(file, outDir), Buffer.from(await response.arrayBuffer()))
  console.log(`fetched ${file}`)
}
