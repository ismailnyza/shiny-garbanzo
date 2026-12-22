import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Diner } from './Diner'
import { Kitchen } from './Kitchen'
import './styles.css'

const path = window.location.pathname
const token = new URLSearchParams(window.location.search).get('token')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {path.startsWith('/kitchen') ? (
      <Kitchen />
    ) : path.startsWith('/r/') && token ? (
      <Diner qrToken={token} />
    ) : (
      <main className="center">
        <h1>Scan the QR code on your table</h1>
      </main>
    )}
  </StrictMode>,
)
