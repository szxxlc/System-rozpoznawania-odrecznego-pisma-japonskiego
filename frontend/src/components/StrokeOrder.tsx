import { useT } from '../i18n/context'
import { classById, strokeOrderUrl } from '../classes'

export default function StrokeOrder({ classId, size = 160 }: { classId: number; size?: number }) {
  const { t } = useT()
  const kanaClass = classById(classId)
  const link = 'underline hover:text-slate-900'
  return (
    <figure className="inline-block">
      <img
        src={strokeOrderUrl(kanaClass)}
        alt={t.strokeOrder.alt(kanaClass.character)}
        width={size}
        height={size}
        className="rounded-xl bg-white"
      />
      <figcaption className="mt-1 text-xs text-slate-700">
        {t.strokeOrder.caption}{' '}
        <a href="https://kanjivg.tagaini.net" className={link}>
          KanjiVG
        </a>{' '}
        <a href="https://creativecommons.org/licenses/by-sa/3.0/" className={link}>
          (CC BY-SA 3.0)
        </a>
      </figcaption>
    </figure>
  )
}
