import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Falta el contenedor raíz de la aplicación.')

document.body.classList.add('bg-slate-950')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
