import { createContext, useContext } from 'react'
import type { AuthService } from './service'
import type { AuthSession } from './types'
import type { StorageService } from '../storage/service'

export interface AuthCtxValue {
  auth: AuthService
  session: AuthSession | null
  /** Serviço de armazenamento da sessão atual (null enquanto inicializa ou sem sessão). */
  storage: StorageService | null
  booted: boolean
  /** Mensagem quando o armazenamento da sessão não pôde ser inicializado. */
  storageError: string | null
  /** Tenta inicializar o armazenamento novamente. */
  retryStorage: () => void
}

export const AuthContext = createContext<AuthCtxValue | null>(null)

export function useAuth(): AuthCtxValue {
  const c = useContext(AuthContext)
  if (!c) throw new Error('useAuth fora do AuthProvider')
  return c
}
