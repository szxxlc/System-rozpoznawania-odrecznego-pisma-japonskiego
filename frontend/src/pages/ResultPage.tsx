import ButtonLink from '../components/ButtonLink'

export default function ResultPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Wynik</h1>
      <ButtonLink to="/write">Następny znak</ButtonLink>
    </section>
  )
}
