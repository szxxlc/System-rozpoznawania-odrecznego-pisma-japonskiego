import { NavLink, Outlet } from 'react-router'
import logo from '../assets/momo-logo.png'
import ApiStatus from './ApiStatus'
import ParticipantCode from './ParticipantCode'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-1.5 font-medium text-slate-900 hover:bg-white/50 ${isActive ? 'bg-white/70' : ''}`

export default function Layout() {
  return (
    <div className="min-h-screen bg-linear-to-b from-momo-pink/50 to-momo-pink/40">
      <header className="sticky top-0 z-10 bg-momo-green/95 shadow">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2">
          <NavLink to="/" aria-label="MOMO – strona główna">
            <img src={logo} alt="MOMO" className="h-10" />
          </NavLink>
          <nav aria-label="Główna nawigacja" className="flex gap-2">
            <NavLink to="/" end className={navLinkClass}>
              Zgoda
            </NavLink>
            <NavLink to="/write" className={navLinkClass}>
              Ćwiczenie
            </NavLink>
            <NavLink to="/collect" className={navLinkClass}>
              Zbieranie danych
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto my-6 max-w-6xl px-4">
        <div className="rounded-3xl bg-white/80 p-6 shadow-xl ring-1 ring-black/5 md:p-10">
          <Outlet />
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-6 text-center">
        <ParticipantCode />
        <ApiStatus />
      </footer>
    </div>
  )
}
