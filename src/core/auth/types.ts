import type { UserProfile } from '../../types'

/** Formato do public/firebase-config.json (chaves públicas do cliente Firebase). */
export interface FirebaseAppConfig {
  apiKey: string
  authDomain: string
  projectId: string
  appId: string
  storageBucket?: string
  messagingSenderId?: string
  measurementId?: string
}

export type AuthMode = 'firebase' | 'local'

export interface AuthSession {
  mode: AuthMode
  profile: UserProfile
  config: FirebaseAppConfig | null
  /** true quando há suporte a "esqueci minha senha" (Firebase Email/Password). */
  resetPasswordSupported: boolean
}

export interface AuthResult {
  ok: boolean
  error?: string
  session?: AuthSession
}
