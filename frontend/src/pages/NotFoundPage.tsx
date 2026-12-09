import ButtonLink from '../components/ButtonLink'
import { useT } from '../i18n/context'

export default function NotFoundPage() {
  const { t } = useT()
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t.notFound.title}</h1>
      <ButtonLink to="/">{t.notFound.home}</ButtonLink>
    </section>
  )
}
