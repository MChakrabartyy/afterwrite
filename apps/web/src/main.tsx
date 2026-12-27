import { hydrateRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk'
import '@fontsource-variable/martian-mono'
import { App } from './App.tsx'
import './styles.css'

hydrateRoot(document.getElementById('root')!, <App />)
