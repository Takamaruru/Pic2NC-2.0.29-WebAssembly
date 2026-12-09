import { Pic2NcProvider } from './Pic2NcContext'
import Ruter from './Ruter'
import './App.css'

export default function App() {
  return (
    <Pic2NcProvider>
      <Ruter />
    </Pic2NcProvider>
  )
}