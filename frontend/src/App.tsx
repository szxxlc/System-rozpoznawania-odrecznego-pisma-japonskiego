import logo from './assets/momo-logo.png'
import { activeClasses } from './classes'

export default function App() {
  return (
    <div>
      <img src={logo} alt="MOMO" className="h-12" />
      <p>{activeClasses.length}</p>
    </div>
  )
}
