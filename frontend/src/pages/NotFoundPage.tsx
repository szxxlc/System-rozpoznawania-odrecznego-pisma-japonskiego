import ButtonLink from '../components/ButtonLink'

export default function NotFoundPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Nie znaleziono strony</h1>
      <ButtonLink to="/">Wróć na stronę główną</ButtonLink>
    </section>
  )
}
