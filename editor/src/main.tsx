import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../design/tide/tokens.css'
import './styles/app.css'
import { App } from './App.tsx'
import { createApi } from './lib/api.ts'
import { locale } from './lib/i18n.ts'

const api = createApi()

document.documentElement.lang = locale

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={api} />
  </StrictMode>,
)
