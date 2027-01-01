import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AuthService } from '../core/auth/service'
import { AuthContext } from '../core/auth/AuthContext'
import type { AuthSession } from '../core/auth/types'
import { StorageService } from '../core/storage/service'
import { StorageContext } from '../core/storage/StorageContext'
import { toStorageError } from '../core/storage/errors'

/**
 * Provedor raiz: liga AuthService → sessão → StorageService (local ou Firestore).
 * As credenciais do Firebase nunca entram no bundle como segredo: o arquivo
 * public/firebase-config.json é opcional (gerado no CI a partir de Secrets).
 *
 * O StorageService é criado UMA vez por sessão (uid + modo). Atualizações de
 * perfil (ex.: mudar o nome) não recriam o armazenamento; ao trocar de conta,
 * o serviço anterior é fechado gravando o que estava pendente e o novo só é
 * exposto depois de inicializado — nunca há dados de um usuário na tela de outro.
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const [auth] = useState(() => new AuthService())
  const [session, setSession] = useState<AuthSession | null>(null)
  const [booted, setBooted] = useState(false)
  const [ready, setReady] = useState<{ svc: StorageService; key: string } | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const sessionRef = useRef<AuthSession | null>(null)

  const sessionKey = session ? `${session.mode}:${session.profile.uid}` : ''

  useEffect(() => auth.on(setSession), [auth])

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  useEffect(() => {
    let alive = true
    auth
      .init()
      .catch(() => undefined)
      .finally(() => {
        if (alive) setBooted(true)
      })
    return () => {
      alive = false
    }
  }, [auth])

  useEffect(() => {
    let alive = true
    setStorageError(null)
    const current = sessionRef.current
    if (!sessionKey || !current) return

    const svc = new StorageService(current.profile, current.config)
    svc
      .init()
      .then(() => {
        if (alive) setReady({ svc, key: sessionKey })
        else void svc.close()
      })
      .catch((err) => {
        if (!alive) return
        setStorageError(toStorageError(err, 'Não foi possível iniciar o armazenamento.').message)
        // Garante que não sobre um serviço antigo associado a outra sessão.
        void svc.close()
      })

    return () => {
      alive = false
      // Fecha o serviço da sessão que está saindo: grava pendências antes de sumir.
      void svc.close()
    }
  }, [sessionKey, attempt])

  const storage = sessionKey && ready && ready.key === sessionKey ? ready.svc : null

  const value = useMemo(
    () => ({
      auth,
      session,
      storage,
      booted,
      storageError: sessionKey ? storageError : null,
      retryStorage: () => setAttempt((n) => n + 1),
    }),
    [auth, session, storage, booted, storageError, sessionKey],
  )

  return (
    <AuthContext.Provider value={value}>
      {storage ? <StorageContext.Provider value={storage}>{children}</StorageContext.Provider> : children}
    </AuthContext.Provider>
  )
}
