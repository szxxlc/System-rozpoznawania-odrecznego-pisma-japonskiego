import ButtonLink from '../components/ButtonLink'

export default function ConsentPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Zgoda na udział w zbieraniu danych</h1>
      <p className="text-slate-600">Treść zgody zostanie dodana wkrótce.</p>
      <ButtonLink to="/write">Dalej</ButtonLink>
    </section>
  )
}
