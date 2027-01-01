import type { AuthResult, AuthSession, FirebaseAppConfig } from './types'
import type { UserProfile } from '../../types'
import { FIREBASE_APP_NAME } from '../firebase-constants'

const LOCAL_SESSION_KEY = 'nexus.local.session'

/**
 * Carrega public/firebase-config.json (opcional). Se o arquivo não existir ou
 * estiver vazio, o sistema opera em "modo local" (visitante, sem senha e sem
 * rede). As chaves do cliente Firebase são públicas por design; a segurança
 * real vem das regras do Firestore e do Auth — nunca de esconder a apiKey.
 */
export async function loadFirebaseConfig(): Promise<FirebaseAppConfig | null> {
  try {
    const res = await fetch('./firebase-config.json', { cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as Partial<FirebaseAppConfig>
    if (!data || !data.apiKey || !data.authDomain || !data.projectId || !data.appId) return null
    return data as FirebaseAppConfig
  } catch {
    return null
  }
}

function localUid(name: string): string {
  let h = 2166136261
  const s = `local:${name.trim().toLowerCase()}`
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `local-${(h >>> 0).toString(36)}`
}

function friendlyError(code: string): string {
  const map: Record<string, string> = {
    'auth/invalid-credential': 'E-mail ou senha inválidos.',
    'auth/invalid-email': 'Endereço de e-mail inválido.',
    'auth/user-not-found': 'Não existe conta com este e-mail.',
    'auth/wrong-password': 'Senha incorreta.',
    'auth/email-already-in-use': 'Este e-mail já está cadastrado.',
    'auth/weak-password': 'A senha deve ter pelo menos 6 caracteres.',
    'auth/too-many-requests': 'Muitas tentativas. Tente novamente em alguns minutos.',
    'auth/network-request-failed': 'Falha de rede. Verifique a conexão e tente novamente.',
    'auth/operation-not-allowed': 'Método Email/Senha não habilitado no Firebase Console.',
    'auth/missing-password': 'Informe a senha.',
    'auth/requires-recent-login': 'Por segurança, faça login novamente.',
  }
  return map[code] ?? `Falha na autenticação (${code || 'erro desconhecido'}).`
}

type FirebaseUserLike = {
  uid: string
  email: string | null
  displayName: string | null
  emailVerified: boolean
}

export class AuthService {
  config: FirebaseAppConfig | null = null
  private fbAuth: unknown = null
  private current: AuthSession | null = null
  private listeners = new Set<(s: AuthSession | null) => void>()

  on(cb: (s: AuthSession | null) => void): () => void {
    this.listeners.add(cb)
    cb(this.current)
    return () => this.listeners.delete(cb)
  }

  private emit(session: AuthSession | null): void {
    this.current = session
    this.listeners.forEach((cb) => cb(session))
  }

  private initPromise: Promise<AuthSession | null> | null = null

  /** Inicializa o provedor uma única vez: Firebase se houver config, senão modo local. */
  init(): Promise<AuthSession | null> {
    if (!this.initPromise) this.initPromise = this.doInit()
    return this.initPromise
  }

  private async doInit(): Promise<AuthSession | null> {
    const config = await loadFirebaseConfig()
    this.config = config
    if (config) {
      try {
        const { initializeApp, getApps } = await import('firebase/app')
        const { getAuth, onAuthStateChanged } = await import('firebase/auth')
        // Reutiliza o app nomeado (o StorageService usa o mesmo) — initializeApp
        // repetido com o mesmo nome lançaria "app/duplicate-app".
        const app = getApps().find((a) => a.name === FIREBASE_APP_NAME) ?? initializeApp(config, FIREBASE_APP_NAME)
        this.fbAuth = getAuth(app)
        await new Promise<void>((resolve) => {
          onAuthStateChanged(this.fbAuth as never, (u) => {
            this.emit(u ? this.firebaseSession(u as FirebaseUserLike) : null)
            resolve()
          })
        })
        return this.current
      } catch {
        // Configuração inválida ou SDK indisponível: segue em modo local em vez
        // de deixar a tela de login quebrada.
        this.config = null
        this.fbAuth = null
      }
    }
    // Modo local: restaura a sessão anônima persistida no próprio navegador.
    const raw = localStorage.getItem(LOCAL_SESSION_KEY)
    if (raw) {
      try {
        const profile = JSON.parse(raw) as UserProfile
        this.emit({ mode: 'local', profile, config: null, resetPasswordSupported: false })
      } catch {
        localStorage.removeItem(LOCAL_SESSION_KEY)
      }
    }
    return this.current
  }

  private firebaseSession(u: FirebaseUserLike): AuthSession {
    const name = u.displayName || u.email?.split('@')[0] || 'Usuário'
    return {
      mode: 'firebase',
      profile: {
        uid: u.uid,
        name,
        email: u.email ?? undefined,
        provider: 'firebase',
        emailVerified: u.emailVerified,
      },
      config: this.config,
      resetPasswordSupported: true,
    }
  }

  /** Cadastro com e-mail/senha (Firebase). Senhas nunca passam pelo código local. */
  async signUpEmail(email: string, password: string, name: string): Promise<AuthResult> {
    if (!this.config || !this.fbAuth) {
      return { ok: false, error: 'Firebase não configurado: use o modo local.' }
    }
    try {
      const { createUserWithEmailAndPassword, updateProfile } = await import('firebase/auth')
      const cred = await createUserWithEmailAndPassword(this.fbAuth as never, email, password)
      await updateProfile(cred.user, { displayName: name.trim() || 'Usuário' })
      const session = this.firebaseSession({
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
        emailVerified: cred.user.emailVerified,
      })
      this.emit(session)
      return { ok: true, session }
    } catch (e) {
      return { ok: false, error: friendlyError((e as { code?: string }).code ?? '') }
    }
  }

  async signInEmail(email: string, password: string): Promise<AuthResult> {
    if (!this.config || !this.fbAuth) {
      return { ok: false, error: 'Firebase não configurado: use o modo local.' }
    }
    try {
      const { signInWithEmailAndPassword } = await import('firebase/auth')
      const cred = await signInWithEmailAndPassword(this.fbAuth as never, email, password)
      const session = this.firebaseSession({
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
        emailVerified: cred.user.emailVerified,
      })
      this.emit(session)
      return { ok: true, session }
    } catch (e) {
      return { ok: false, error: friendlyError((e as { code?: string }).code ?? '') }
    }
  }

  /** Recuperação de senha: apenas no modo Firebase (envio de e-mail pelo Auth). */
  async sendPasswordReset(email: string): Promise<AuthResult> {
    if (!this.config || !this.fbAuth) {
      return {
        ok: false,
        error: 'Recuperação por e-mail só existe quando o Firebase Auth está configurado.',
      }
    }
    try {
      const { sendPasswordResetEmail } = await import('firebase/auth')
      await sendPasswordResetEmail(this.fbAuth as never, email)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: friendlyError((e as { code?: string }).code ?? '') }
    }
  }

  /**
   * Entrada local (visitante). Nenhuma senha é armazenada: o identificador é
   * derivado do nome e os dados ficam apenas neste navegador.
   */
  signInLocal(name: string): AuthResult {
    const trimmed = name.trim() || 'Visitante'
    const profile: UserProfile = { uid: localUid(trimmed), name: trimmed, provider: 'local' }
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(profile))
    const session: AuthSession = {
      mode: 'local',
      profile,
      config: null,
      resetPasswordSupported: false,
    }
    this.emit(session)
    return { ok: true, session }
  }

  async signOut(): Promise<void> {
    if (this.config && this.fbAuth) {
      const { signOut } = await import('firebase/auth')
      await signOut(this.fbAuth as never)
    }
    localStorage.removeItem(LOCAL_SESSION_KEY)
    this.emit(null)
  }

  async updateDisplayName(name: string): Promise<void> {
    if (!this.current) return
    if (this.config && this.fbAuth) {
      try {
        const { updateProfile } = await import('firebase/auth')
        const fb = this.fbAuth as { currentUser: FirebaseUserLike | null }
        if (fb.currentUser) await updateProfile(fb.currentUser as never, { displayName: name })
      } catch {
        /* nome local já atualizado abaixo; falha de rede não derruba a sessão */
      }
    }
    const profile: UserProfile = { ...this.current.profile, name }
    if (this.current.mode === 'local') localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(profile))
    this.emit({ ...this.current, profile })
  }
}
