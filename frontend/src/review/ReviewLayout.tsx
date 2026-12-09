import { useState } from 'react'
import { NavLink, Outlet } from 'react-router'
import type { ReviewContext } from './reviewContext'
import { clearToken, getToken, setToken } from './reviewApi'

const buttonClass = 'rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50 disabled:opacity-50'

/** Gate of the reviewer panel: asks for the token, then renders the nested review pages. */
export default function ReviewLayout() {
  const [token, setTokenState] = useState(getToken)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  const logout = (reason?: string) => {
    clearToken()
    setTokenState(null)
    setMessage(reason ?? null)
  }

  if (!token) {
    const login = (event: React.FormEvent) => {
      event.preventDefault()
      const value = draft.trim()
      if (!value) return
      setToken(value)
      setTokenState(value)
      setDraft('')
      setMessage(null)
    }
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">Panel recenzji</h1>
        <form onSubmit={login} className="max-w-sm space-y-3">
          <div>
            <label htmlFor="reviewer-token" className="block font-medium">
              Token recenzenta
            </label>
            <input
              id="reviewer-token"
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-400 bg-white px-3 py-2"
            />
          </div>
          {message && <p role="alert">{message}</p>}
          <button type="submit" className={buttonClass}>
            Zaloguj
          </button>
        </form>
      </section>
    )
  }

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Panel recenzji</h1>
        <button type="button" onClick={() => logout()} className={buttonClass}>
          Wyloguj
        </button>
      </div>
      <nav aria-label="Panel recenzji" className="flex gap-4">
        {[
          ['/review', 'Próbki', true],
          ['/review/quick', 'Szybka weryfikacja', false],
          ['/review/export', 'Eksport danych', false],
        ].map(([to, label, end]) => (
          <NavLink key={String(to)} to={String(to)} end={Boolean(end)} className={({ isActive }) => (isActive ? 'font-bold underline' : 'underline')}>
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={{ token, logout } satisfies ReviewContext} />
    </section>
  )
}
