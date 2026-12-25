import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { applyLook } from './i18n'
import { useSettings } from './lib/settings'
import './styles.css'

// before the first paint, so a light or right-to-left page does not flash dark or mirrored
const look = useSettings.getState()
applyLook(look.lang, look.theme)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
