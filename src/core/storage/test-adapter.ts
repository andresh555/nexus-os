import type { StorageAdapter } from './adapter'
import type { UserProfile } from '../../types'
import { StorageService } from './service'

/**
 * Adaptador em memória com controles de falha/latência para os testes de
 * integridade. Clona os valores na entrada e saída, como o localStorage faz.
 */
export class MemoryAdapter implements StorageAdapter {
  readonly kind = 'local' as const
  readonly label = 'memória (teste)'
  store = new Map<string, unknown>()
  writes: { key: string; value: unknown }[] = []
  setCalls = 0
  getCalls = 0
  failNextSet: unknown = null
  failNextGet: unknown = null
  failSetKey: string | null = null
  failSetKeyError: unknown = null
  /** Quando definido, toda gravação espera este promise antes de concluir. */
  hold: Promise<void> | null = null
  private watchers = new Map<string, Set<(v: unknown) => void>>()

  async init(): Promise<void> {}

  private clone<T>(v: T): T {
    return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T)
  }

  async get<T>(key: string): Promise<T | null> {
    this.getCalls++
    if (this.failNextGet) {
      const e = this.failNextGet
      this.failNextGet = null
      throw e
    }
    if (!this.store.has(key)) return null
    return this.clone(this.store.get(key)) as T
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.setCalls++
    if (this.hold) await this.hold
    if (this.failSetKey === key) {
      const e = this.failSetKeyError ?? new Error('falha simulada')
      this.failSetKey = null
      throw e
    }
    if (this.failNextSet) {
      const e = this.failNextSet
      this.failNextSet = null
      throw e
    }
    const copy = this.clone(value)
    this.writes.push({ key, value: copy })
    this.store.set(key, copy)
  }

  async remove(key: string): Promise<void> {
    this.store.delete(key)
  }

  async listKeys(prefix: string): Promise<string[]> {
    return [...this.store.keys()].filter((k) => k.startsWith(prefix)).sort()
  }

  watch(key: string, cb: (value: unknown) => void): () => void {
    let set = this.watchers.get(key)
    if (!set) {
      set = new Set()
      this.watchers.set(key, set)
    }
    set.add(cb)
    return () => set!.delete(cb)
  }

  /** Simula a gravação feita por outra aba. */
  emitExternal(key: string, value: unknown): void {
    this.watchers.get(key)?.forEach((cb) => cb(value))
  }
}

export function profile(uid: string, name = uid): UserProfile {
  return { uid, name, provider: 'local' }
}

export async function makeService(adapter: StorageAdapter, uid = 'u-1'): Promise<StorageService> {
  const svc = new StorageService(profile(uid), null, adapter)
  await svc.init()
  return svc
}

export function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
