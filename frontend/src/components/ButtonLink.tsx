import { Link } from 'react-router'

export default function ButtonLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-block rounded-xl bg-slate-900 px-5 py-2.5 font-medium text-white hover:bg-slate-700"
    >
      {children}
    </Link>
  )
}
