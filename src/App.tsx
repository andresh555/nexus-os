import { useEffect, useState } from 'react'
import { AppProvider } from './state/AppProvider'
import { useAuth } from './core/auth/AuthContext'
import BootScreen from './desktop/BootScreen'
import LoginScreen from './desktop/LoginScreen'
import Desktop from './desktop/Desktop'

function Shell() {
  const { booted, session, storage, storageError, retryStorage } = useAuth()
  const [splashDone, setSplashDone] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => setSplashDone(true), 1400)
    return () => window.clearTimeout(t)
  }, [])

  if (!booted || !splashDone) return <BootScreen />
  if (!session) return <LoginScreen />
  if (storageError) return <BootScreen error={storageError} onRetry={retryStorage} />
  if (!storage) return <BootScreen message="Carregando seu perfil…" />
  return <Desktop />
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
