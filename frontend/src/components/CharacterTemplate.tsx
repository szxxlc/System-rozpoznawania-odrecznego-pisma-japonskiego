import { useT } from '../i18n/context'
import { classById } from '../classes'

export default function CharacterTemplate({ classId, size = 160 }: { classId: number; size?: number }) {
  const { t } = useT()
  const { character, romaji } = classById(classId)
  return (
    <div
      role="img"
      aria-label={t.common.templateAria(character, romaji)}
      className="flex items-center justify-center font-kana font-semibold leading-none text-slate-800 select-none"
      style={{ width: size, height: size, fontSize: size * 0.75 }}
    >
      {character}
    </div>
  )
}
