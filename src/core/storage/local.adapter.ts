import type { StorageAdapter } from './adapter'
import { StorageError, toStorageError } from './errors'

const PREFIX = 'nexus.v1'

function ns(uid: string): string {
  return `${PREFIX}:${uid}:`
}

/**
 * Adaptador local (localStorage). Isola dados por UID: cada perfil gravado
 * no navegador usa um namespace próprio. Sem rede e sem cobrança.
 */
export class LocalAdapter implements StorageAdapter {
  readonly kind = 'local' as const
  readonly label = 'Armazenamento local do navegador (localStorage)'
  private namespace: string

  constructor(uid: string) {
    this.namespace = ns(uid)
  }

  private full(key: string): string {
    return this.namespace + key
  }

  async init(): Promise<void> {
    // Verifica se o localStorage está utilizável (modo privado restritivo, cookies bloqueados…).
    try {
      const probe = `${this.namespace}__probe__`
      localStorage.setItem(probe, '1')
      localStorage.removeItem(probe)
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async get<T>(key: string): Promise<T | null> {
    let raw: string | null
    try {
      raw = localStorage.getItem(this.full(key))
    } catch (e) {
      throw toStorageError(e)
    }
    if (raw === null) return null
    try {
      return JSON.parse(raw) as T
    } catch (e) {
      // Dado existe mas está ilegível: NUNCA tratar como "vazio", senão o
      // primeiro salvamento apagaria o conteúdo original sem aviso.
      throw new StorageError(
        'corrupt',
        `Os dados de "${key}" estão corrompidos e não puderam ser lidos. O conteúdo original foi preservado.`,
        e,
      )
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    let raw: string
    try {
      raw = JSON.stringify(value)
    } catch (e) {
      throw new StorageError('invalid', 'O valor não pôde ser serializado para gravação.', e)
    }
    if (raw === undefined) throw new StorageError('invalid', 'O valor não pôde ser serializado para gravação.')
    try {
      localStorage.setItem(this.full(key), raw)
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async remove(key: string): Promise<void> {
    try {
      localStorage.removeItem(this.full(key))
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async listKeys(prefix: string): Promise<string[]> {
    const out: string[] = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && k.startsWith(this.namespace + prefix)) out.push(k.slice(this.namespace.length))
      }
    } catch (e) {
      throw toStorageError(e)
    }
    return out.sort()
  }

  /**
   * Sincronização entre abas: o evento `storage` do navegador só dispara em
   * OUTRAS abas quando esta grava/remove. A aba que gravou é a fonte da verdade
   * e aplica o valor em memória imediatamente; as demais recebem por aqui.
   */
  watch(key: string, cb: (value: unknown) => void): () => void {
    if (typeof window === 'undefined') return () => undefined
    const target = this.full(key)
    const handler = (e: StorageEvent) => {
      if (e.storageArea !== localStorage) return
      if (e.key !== target) return
      if (e.newValue === null) {
        cb(null)
        return
      }
      try {
        cb(JSON.parse(e.newValue))
      } catch {
        /* conteúdo ilegível: ignora o evento; o estado atual permanece */
      }
    }
    window.addEventListener('storage', handler)
    return () => window.removeEventListener('storage', handler)
  }
}

/** Remove todos os dados de um perfil local (usado em "Sair" / limpar dados). */
export function clearLocalProfile(uid: string): void {
  const prefix = ns(uid)
  Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .forEach((k) => localStorage.removeItem(k))
}
