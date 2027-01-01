import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FsNode } from '../../apps/files/fs.service'

/**
 * Fake mínimo do SDK modular do Firestore, em memória, para provar a ESTRUTURA
 * gravada pelo FirebaseAdapter sem projeto Firebase real (não substitui a
 * validação ao vivo, que continua dependendo do console do usuário).
 */
const h = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  const apps: { name: string }[] = []
  const calls = { initializeApp: 0, batchCommits: 0, sets: 0, deletes: 0, getDocs: 0 }
  let failNextCommit: unknown = null

  const clone = <T,>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T))
  const join = (segs: string[]) => segs.filter(Boolean).join('/')

  // Mesmas regras de paridade do SDK real: coleção = nº ímpar de segmentos,
  // documento = nº par. Assim um caminho inválido (ex.: parts em profundidade
  // par) falha aqui como falharia no Firestore de verdade.
  const collection = (_db: unknown, ...segs: string[]) => {
    const s = segs.filter(Boolean)
    if (s.length % 2 === 0) {
      throw new Error(`Invalid collection reference. Collection references must have an odd number of segments, but ${join(s)} has ${s.length}.`)
    }
    return { __col: true, path: join(s) }
  }
  const doc = (a: { __col?: boolean; path?: string } | unknown, ...segs: string[]) => {
    const base = a && (a as { __col?: boolean }).__col ? [(a as { path: string }).path] : []
    const all = join([...base, ...segs]).split('/').filter(Boolean)
    if (all.length % 2 !== 0) {
      throw new Error(`Invalid document reference. Document references must have an even number of segments, but ${all.join('/')} has ${all.length}.`)
    }
    return { path: all.join('/') }
  }
  const getDoc = async (ref: { path: string }) => ({
    exists: () => store.has(ref.path),
    data: () => clone(store.get(ref.path)),
  })
  const setDoc = async (ref: { path: string }, data: unknown, opts?: { merge?: boolean }) => {
    calls.sets++
    const prev = store.get(ref.path) as Record<string, unknown> | undefined
    store.set(ref.path, opts?.merge && prev ? { ...prev, ...clone(data as object) } : clone(data))
  }
  const deleteDoc = async (ref: { path: string }) => {
    calls.deletes++
    store.delete(ref.path)
  }
  const getDocs = async (col: { path: string }) => {
    calls.getDocs++
    const prefix = col.path + '/'
    const docs = [...store.keys()]
      .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .sort()
      .map((p) => ({ id: p.slice(prefix.length), data: () => clone(store.get(p)) }))
    return { docs }
  }
  const writeBatch = (_db: unknown) => {
    const ops: (() => void)[] = []
    const batch = {
      set(ref: { path: string }, data: unknown) {
        ops.push(() => {
          calls.sets++
          store.set(ref.path, clone(data))
        })
        return batch
      },
      delete(ref: { path: string }) {
        ops.push(() => {
          calls.deletes++
          store.delete(ref.path)
        })
        return batch
      },
      commit: async () => {
        if (failNextCommit) {
          const e = failNextCommit
          failNextCommit = null
          throw e
        }
        calls.batchCommits++
        ops.forEach((f) => f())
        return []
      },
    }
    return batch
  }
  const getFirestore = () => ({ __db: true })
  const initializeApp = (_config: unknown, name = '[DEFAULT]') => {
    calls.initializeApp++
    if (apps.some((a) => a.name === name)) {
      const e = new Error('Firebase: duplicate app') as Error & { code?: string }
      e.code = 'app/duplicate-app'
      throw e
    }
    const app = { name }
    apps.push(app)
    return app
  }
  const getApps = () => apps

  return {
    store,
    apps,
    calls,
    clone,
    collection,
    doc,
    getDoc,
    setDoc,
    deleteDoc,
    getDocs,
    writeBatch,
    getFirestore,
    initializeApp,
    getApps,
    setFailNextCommit: (e: unknown) => (failNextCommit = e),
    reset() {
      store.clear()
      apps.length = 0
      calls.initializeApp = 0
      calls.batchCommits = 0
      calls.sets = 0
      calls.deletes = 0
      calls.getDocs = 0
      failNextCommit = null
    },
  }
})

vi.mock('firebase/app', () => ({ initializeApp: h.initializeApp, getApps: h.getApps }))
vi.mock('firebase/firestore', () => ({
  collection: h.collection,
  doc: h.doc,
  getDoc: h.getDoc,
  setDoc: h.setDoc,
  deleteDoc: h.deleteDoc,
  getDocs: h.getDocs,
  writeBatch: h.writeBatch,
  getFirestore: h.getFirestore,
}))

import { FirebaseAdapter } from './firebase.adapter'
import { FILE_MAX_CHARS, PART_MAX_CHARS } from './fs-cloud'

const config = { apiKey: 'k', authDomain: 'x.firebaseapp.com', projectId: 'p', appId: 'a' }
const UID = 'uid-1'

async function makeAdapter(): Promise<FirebaseAdapter> {
  const a = new FirebaseAdapter(config, UID)
  await a.init()
  return a
}

const tree = (): FsNode[] => [
  { id: 'root', parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
  { id: 'dir', parentId: 'root', name: 'Documentos', type: 'folder', createdAt: 1, updatedAt: 1 },
  { id: 'small', parentId: 'dir', name: 'nota.txt', type: 'file', mime: 'text/plain', content: 'olá mundo', createdAt: 1, updatedAt: 5 },
  { id: 'big', parentId: 'dir', name: 'foto.bin', type: 'file', mime: 'application/octet-stream', content: 'Z'.repeat(PART_MAX_CHARS * 2 + 10), createdAt: 1, updatedAt: 5 },
]

beforeEach(() => h.reset())

describe('FirebaseAdapter — inicialização', () => {
  it('reutiliza o app nomeado: inicializar duas vezes (novo login/troca de sessão) não lança duplicate-app', async () => {
    await makeAdapter()
    await expect(makeAdapter()).resolves.toBeInstanceOf(FirebaseAdapter)
    expect(h.calls.initializeApp).toBe(1)
  })
})

describe('FirebaseAdapter — chaves pequenas', () => {
  it('grava em users/{uid}/data/{chave} e lê de volta', async () => {
    const a = await makeAdapter()
    await a.set('notes.items', [{ id: 'n1' }])
    expect(h.store.get(`users/${UID}/data/notes.items`)).toMatchObject({ value: [{ id: 'n1' }] })
    expect(await a.get('notes.items')).toEqual([{ id: 'n1' }])
    expect(await a.get('inexistente')).toBeNull()
  })

  it('recusa documento comum acima de ~900 KB com erro claro (em vez de estourar o limite do Firestore)', async () => {
    const a = await makeAdapter()
    await expect(a.set('notes.items', 'x'.repeat(1_000_000))).rejects.toMatchObject({ code: 'too-large' })
    expect(h.store.size).toBe(0)
  })

  it('mapeia permission-denied para StorageError "denied" com orientação sobre as regras', async () => {
    const a = await makeAdapter()
    const err = Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' })
    h.setFailNextCommit(err)
    await expect(a.set('fs.nodes', tree())).rejects.toMatchObject({ code: 'denied' })
  })
})

describe('FirebaseAdapter — sistema de arquivos em documentos separados', () => {
  it('NÃO guarda os arquivos em um único documento: metadados sem conteúdo + uma parte por bloco', async () => {
    const a = await makeAdapter()
    await a.set('fs.nodes', tree())

    // não existe documento único com tudo
    expect(h.store.has(`users/${UID}/data/fs.nodes`)).toBe(false)

    const metaPath = `users/${UID}/fs/meta`
    const meta = h.store.get(metaPath) as { v: number; nodes: { id: string; content?: string; parts: number; size: number }[] }
    expect(meta).toBeTruthy()
    expect(meta.v).toBe(1)
    expect(meta.nodes).toHaveLength(4)
    for (const n of meta.nodes) expect(n).not.toHaveProperty('content')

    // arquivo pequeno → 1 documento de parte próprio
    const smallPart = `users/${UID}/fs/meta/files/small/parts/000000`
    expect(h.store.get(smallPart)).toEqual({ i: 0, data: 'olá mundo' })

    // arquivo grande → 3 partes, nenhuma acima de PART_MAX_CHARS, nenhum documento com o arquivo inteiro
    const bigBase = `users/${UID}/fs/meta/files/big/parts/`
    const bigParts = [...h.store.keys()].filter((k) => k.startsWith(bigBase)).sort()
    expect(bigParts.map((p) => p.slice(bigBase.length))).toEqual(['000000', '000001', '000002'])
    for (const p of bigParts) {
      const d = h.store.get(p) as { data: string }
      expect(d.data.length).toBeLessThanOrEqual(PART_MAX_CHARS)
    }
    // pastas não têm documento de conteúdo
    expect([...h.store.keys()].some((k) => k.includes('/files/root/') || k.includes('/files/dir/'))).toBe(false)
    // o maior documento gravado continua muito abaixo de 1 MiB
    const maxDoc = Math.max(...[...h.store.values()].map((v) => JSON.stringify(v).length))
    expect(maxDoc).toBeLessThan(500_000)
  })

  it('lê de volta e remonta a árvore exatamente igual', async () => {
    const a = await makeAdapter()
    const original = tree()
    await a.set('fs.nodes', original)
    expect(await a.get('fs.nodes')).toEqual(original)

    // Um "recarregamento" (nova instância) também remonta a partir dos documentos.
    const b = await makeAdapter()
    expect(await b.get('fs.nodes')).toEqual(original)
  })

  it('ao salvar de novo, só o arquivo alterado é reescrito', async () => {
    const a = await makeAdapter()
    const original = tree()
    await a.set('fs.nodes', original)
    const setsBefore = h.calls.sets
    const bigPartBefore = h.store.get(`users/${UID}/fs/meta/files/big/parts/000000`)

    const changed = original.map((n) => (n.id === 'small' ? { ...n, content: 'olá mundo (editado)', updatedAt: 9 } : n))
    await a.set('fs.nodes', changed)

    // 1 escrita do meta + 1 parte do arquivo pequeno = 2 (o grande e as pastas não são regravados)
    expect(h.calls.sets - setsBefore).toBe(2)
    expect(h.store.get(`users/${UID}/fs/meta/files/big/parts/000000`)).toBe(bigPartBefore) // mesmo objeto, não regravado
    expect(h.store.get(`users/${UID}/fs/meta/files/small/parts/000000`)).toEqual({ i: 0, data: 'olá mundo (editado)' })
  })

  it('encolher ou excluir um arquivo apaga as partes que sobraram', async () => {
    const a = await makeAdapter()
    const original = tree()
    await a.set('fs.nodes', original)

    // encolhe o grande para 5 caracteres → partes 1 e 2 somem
    await a.set('fs.nodes', original.map((n) => (n.id === 'big' ? { ...n, content: 'curto' } : n)))
    const bigKeys = [...h.store.keys()].filter((k) => k.startsWith(`users/${UID}/fs/meta/files/big/parts/`))
    expect(bigKeys).toEqual([`users/${UID}/fs/meta/files/big/parts/000000`])
    expect(h.store.get(`users/${UID}/fs/meta/files/big/parts/000000`)).toEqual({ i: 0, data: 'curto' })

    // exclui o pequeno → nenhuma parte dele permanece
    await a.set('fs.nodes', original.filter((n) => n.id !== 'small').map((n) => (n.id === 'big' ? { ...n, content: 'curto' } : n)))
    expect([...h.store.keys()].some((k) => k.startsWith(`users/${UID}/fs/meta/files/small/`))).toBe(false)
    const back = await a.get<FsNode[]>('fs.nodes')
    expect(back?.map((n) => n.id)).toEqual(['root', 'dir', 'big'])
  })

  it('listKeys inclui fs.nodes quando existe e remove("fs.nodes") apaga meta e partes', async () => {
    const a = await makeAdapter()
    await a.set('settings', { theme: 'ocean' })
    expect(await a.listKeys('')).toEqual(['settings'])

    await a.set('fs.nodes', tree())
    expect(await a.listKeys('')).toEqual(['fs.nodes', 'settings'])
    expect(await a.listKeys('fs')).toEqual(['fs.nodes'])

    await a.remove('fs.nodes')
    expect(await a.get('fs.nodes')).toBeNull()
    expect([...h.store.keys()].filter((k) => k.startsWith(`users/${UID}/fs/`))).toEqual([])
    expect(await a.listKeys('')).toEqual(['settings'])
  })

  it('recusa arquivo acima do limite total da nuvem com mensagem específica', async () => {
    const a = await makeAdapter()
    const huge: FsNode[] = [
      { id: 'root', parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
      { id: 'h', parentId: 'root', name: 'enorme.bin', type: 'file', content: 'x'.repeat(FILE_MAX_CHARS + 1), createdAt: 1, updatedAt: 1 },
    ]
    await expect(a.set('fs.nodes', huge)).rejects.toMatchObject({ code: 'too-large' })
    expect(h.store.size).toBe(0)
  })

  it('os dados ficam sob o UID da sessão (isolamento por caminho)', async () => {
    const a = await makeAdapter()
    await a.set('fs.nodes', tree())
    await a.set('notes.items', [])
    const paths = [...h.store.keys()]
    expect(paths.length).toBeGreaterThan(0)
    for (const p of paths) expect(p.startsWith(`users/${UID}/`)).toBe(true)
    expect(paths.some((p) => p.startsWith('users/outro-uid/'))).toBe(false)
  })
})
