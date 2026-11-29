import ButtonLink from '../components/ButtonLink'
import { activeClasses } from '../classes'

export default function WritePage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Napisz znak</h1>
      <p className="text-slate-600">Liczba aktywnych klas: {activeClasses.length}</p>
      <ButtonLink to="/result">Zobacz wynik</ButtonLink>
    </section>
  )
}
