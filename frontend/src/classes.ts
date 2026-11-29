import classSet from '@shared/classes.json'

export type KanaClass = {
  id: number
  character: string
  romaji: string
  script: 'hiragana' | 'katakana'
  unicode: string
  active: boolean
}

export const classSetVersion: string = classSet.class_set_version
export const classes: KanaClass[] = classSet.classes as KanaClass[]
export const activeClasses: KanaClass[] = classes.filter((c) => c.active)
