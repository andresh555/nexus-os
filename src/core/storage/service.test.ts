import { describe, expect, it } from 'vitest'
import { StorageService } from './service'
import type { StorageAdapter } from './adapter'
import type { UserProfile } from '../../types'

/** Adapter em memória para testar backup/isolamento sem depender do navegador ou da nuvem. */
class MemoryAdapter implements StorageAdapter {
  readonly kind = 'local' as const
  readonly label = 'memória'
  private store = new Map<string, unknown>()
  async init(): Promise<void> {}
  async get<T>(key: string): Promise<T | null> {
    return this.store.has(key) ? (this.store.get(key) as T) : null
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, value)
  }
  async remove(key: string): Promise<void> {
    this.store.delete(key)
  }
  async listKeys(prefix: string): Promise<string[]> {
    return [...this.store.keys()].filter((k) => k.startsWith(prefix)).sort()
  }
  raw() {
    return this.store
  }
}

function svc(uid: string) {
  const profile: UserProfile = { uid, name: uid, provider: 'local' }
  const s = new StorageService(profile, null)
  ;(s as unknown as { adapter: MemoryAdapter }).adapter = new MemoryAdapter()
  return s
}

describe('StorageService — backup e isolamento lógico', () => {
  it('exportAll copia todas as chaves e importAll restaura com os mesmos valores', async () => {
    const a = svc('u-1')
    await a.set('notes.items', [{ id: 'n1', title: 'A', body: '', tags: [], pinned: false, color: 'transparent', createdAt: 1, updatedAt: 1 }])
    await a.set('fs.nodes', [
      { id: 'root', parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
      { id: 'f1', parentId: 'root', name: 'a.txt', type: 'file', content: 'oi', createdAt: 1, updatedAt: 1 },
    ])
    await a.set('settings', { theme: 'ocean' })

    const backup = await a.exportAll()
    expect(Object.keys(backup).sort()).toEqual(['fs.nodes', 'notes.items', 'settings'])

    const b = svc('u-2')
    const n = await b.importAll(backup)
    expect(n).toBe(3)
    expect(await b.get('notes.items')).toEqual([{ id: 'n1', title: 'A', body: '', tags: [], pinned: false, color: 'transparent', createdAt: 1, updatedAt: 1 }])
    expect((await b.get<{ theme: string }>('settings'))?.theme).toBe('ocean')
    expect((await b.get<{ id: string }[]>('fs.nodes'))?.length).toBe(2)
  })

  it('clearAll remove somente as chaves do serviço/adapter atual', async () => {
    const a = svc('u-1')
    const b = svc('u-2')
    await a.set('k', 1)
    await b.set('k', 2)
    await a.clearAll()
    expect(await a.get('k')).toBeNull()
    expect(await b.get('k')).toBe(2)
  })

  it('importAll ignora valores indefinidos e sobrescreve chave existente', async () => {
    const a = svc('u-1')
    await a.set('settings', { theme: 'light' })
    const n = await a.importAll({ settings: { theme: 'mono'}, missing: undefined })
    expect(n).toBe(1)
    expect((await a.get<{ theme: string }>('settings'))?.theme).toBe('mono')
  })
})
