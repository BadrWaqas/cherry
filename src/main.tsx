import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted fonts. Each subset loads only when the page uses its characters.
import '@fontsource-variable/fraunces/soft.css'
import '@fontsource-variable/figtree/wght.css'
import './ui/theme/tokens.css'
import './ui/theme/base.css'
import App from './App'
import { loadSoundOn, unlockAudioOnGesture } from './ui/sound'

// Browsers only allow audio after a user gesture: get it ready on the first one.
unlockAudioOnGesture(loadSoundOn)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
