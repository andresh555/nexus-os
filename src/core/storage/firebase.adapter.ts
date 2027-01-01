import type { StorageAdapter } from './adapter'
import type { FirebaseAppConfig } from '../auth/types'
import type { FsNode } from '../../apps/files/fs.service'
import { StorageError, toStorageError } from './errors'
import { FIREBASE_APP_NAME } from '../firebase-constants'
import {
  DOC_MAX_BYTES,
  FILE_MAX_CHARS,
  assembleFsNodes,
  byteLengthOf,
  joinParts,
  partDocId,
  planFsWrite,
  type CloudFsMeta,
} from './fs-cloud'

/** Chave lógica do sistema de arquivos (tem armazenamento próprio: ver fs-cloud.ts). */
export const FS_KEY = 'fs.nodes'

const BATCH_LIMIT = 450

/**
 * Adaptador Cloud Firestore (Firebase, plano Spark gratuito).
 *
 * Chaves pequenas (notas, agenda, preferências, histórico):
 *   users/{uid}/data/{chave} -> { value, updatedAt }
 *
 * Sistema de arquivos (metadados separados do conteúdo, um documento por parte):
 *   users/{uid}/fs/meta
 *   users/{uid}/fs/meta/files/{nodeId}/parts/{índice}
 *
 * O uid vem do Firebase Auth; as regras em firebase/firestore.rules garantem
 * que um usuário só leia/grave a própria subcoleção.
 *
 * O SDK é carregado dinamicamente: sem firebase-config.json o app não
 * importa Firebase e opera apenas no modo local.
 */
export class FirebaseAdapter implements StorageAdapter {
  readonly kind = 'firebase' as const
  readonly label = 'Nuvem — Cloud Firestore (plano Spark gratuito)'
  private db: import('firebase/firestore').Firestore | null = null
  private m: typeof import('firebase/firestore') | null = null
  private config: FirebaseAppConfig
  private uid: string

  // Último estado conhecido do sistema de arquivos (para gravar só o que mudou).
  private fsKnown: Map<string, string> | null = null
  private fsKnownParts: Map<string, number> = new Map()
  private fsQueue: Promise<void> = Promise.resolve()

  constructor(config: FirebaseAppConfig, uid: string) {
    this.config = config
    this.uid = uid
  }

  async init(): Promise<void> {
    try {
      const { initializeApp, getApps } = await import('firebase/app')
      this.m = await import('firebase/firestore')
      // Reutiliza o app já criado pelo AuthService (ou cria uma única vez).
      const app =
        getApps().find((a) => a.name === FIREBASE_APP_NAME) ?? initializeApp(this.config, FIREBASE_APP_NAME)
      this.db = this.m.getFirestore(app)
    } catch (e) {
      throw toStorageError(e, 'Não foi possível iniciar a conexão com a nuvem.')
    }
  }

  private fs(): typeof import('firebase/firestore') {
    if (!this.db || !this.m) throw new StorageError('not-ready', 'A nuvem ainda não foi inicializada.')
    return this.m
  }

  private dataCol() {
    const m = this.fs()
    return m.collection(this.db!, 'users', this.uid, 'data')
  }

  private docRef(key: string) {
    return this.fs().doc(this.dataCol(), key)
  }

  private metaRef() {
    return this.fs().doc(this.db!, 'users', this.uid, 'fs', 'meta')
  }

  private partsCol(nodeId: string) {
    return this.fs().collection(this.db!, 'users', this.uid, 'fs', 'meta', 'files', nodeId, 'parts')
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      if (key === FS_KEY) return (await this.getFs()) as T | null
      const m = this.fs()
      const snap = await m.getDoc(this.docRef(key))
      if (!snap.exists()) return null
      const data = snap.data() as { value?: T }
      return data.value ?? null
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    if (key === FS_KEY) {
      const nodes = (Array.isArray(value) ? value : []) as FsNode[]
      const run = this.fsQueue.then(() => this.writeFs(nodes))
      this.fsQueue = run.catch(() => undefined)
      return run
    }
    try {
      if (byteLengthOf(value) > DOC_MAX_BYTES) {
        throw new StorageError(
          'too-large',
          `O conjunto "${key}" excede o limite de 1 MiB por documento do Firestore.`,
        )
      }
      await this.fs().setDoc(this.docRef(key), { value, updatedAt: Date.now() }, { merge: true })
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async remove(key: string): Promise<void> {
    try {
      if (key === FS_KEY) {
        const run = this.fsQueue.then(() => this.removeFs())
        this.fsQueue = run.catch(() => undefined)
        return run
      }
      await this.fs().deleteDoc(this.docRef(key))
    } catch (e) {
      throw toStorageError(e)
    }
  }

  async listKeys(prefix: string): Promise<string[]> {
    try {
      const m = this.fs()
      const snap = await m.getDocs(this.dataCol())
      const keys = snap.docs.map((d) => d.id)
      if (prefix === '' || FS_KEY.startsWith(prefix)) {
        const meta = await m.getDoc(this.metaRef())
        if (meta.exists()) keys.push(FS_KEY)
      }
      return keys.filter((k) => k.startsWith(prefix)).sort()
    } catch (e) {
      throw toStorageError(e)
    }
  }

  // -------------------------------------------------------------------------
  // Sistema de arquivos: metadados em um documento, conteúdo por arquivo/parte
  // -------------------------------------------------------------------------

  private async getFs(): Promise<FsNode[] | null> {
    const m = this.fs()
    const metaSnap = await m.getDoc(this.metaRef())
    if (!metaSnap.exists()) {
      this.fsKnown = new Map()
      this.fsKnownParts = new Map()
      return null
    }
    const meta = metaSnap.data() as CloudFsMeta
    const nodes = Array.isArray(meta.nodes) ? meta.nodes : []
    const contents = new Map<string, string>()
    const partsCount = new Map<string, number>()

    await Promise.all(
      nodes
        .filter((n) => n.type === 'file' && n.parts > 0)
        .map(async (n) => {
          const snap = await m.getDocs(this.partsCol(n.id))
          const parts = snap.docs
            .map((d) => ({ id: d.id, data: String((d.data() as { data?: unknown }).data ?? '') }))
            .sort((a, b) => a.id.localeCompare(b.id))
          contents.set(n.id, joinParts(parts.map((p) => p.data)))
          partsCount.set(n.id, parts.length)
        }),
    )

    this.fsKnown = contents
    this.fsKnownParts = partsCount
    return assembleFsNodes({ v: 1, updatedAt: meta.updatedAt ?? 0, nodes }, contents)
  }

  private async writeFs(nodes: FsNode[]): Promise<void> {
    const m = this.fs()
    try {
      for (const n of nodes) {
        if (n.type === 'file' && (n.content?.length ?? 0) > FILE_MAX_CHARS) {
          throw new StorageError(
            'too-large',
            `O arquivo "${n.name}" excede ${Math.round(FILE_MAX_CHARS / 1_000_000)} milhões de caracteres e não cabe na nuvem gratuita. Use o modo local ou reduza o arquivo.`,
          )
        }
      }
      const known = this.fsKnown ?? new Map<string, string>()
      const knownParts = this.fsKnownParts ?? new Map<string, number>()
      const plan = planFsWrite(nodes, known)

      const tasks: ((b: import('firebase/firestore').WriteBatch) => void)[] = []
      tasks.push((b) => b.set(this.metaRef(), plan.meta))

      for (const { nodeId, parts } of plan.put) {
        const old = knownParts.get(nodeId) ?? 0
        parts.forEach((data, i) => {
          tasks.push((b) => b.set(m.doc(this.partsCol(nodeId), partDocId(i)), { i, data }))
        })
        for (let i = parts.length; i < old; i++) {
          tasks.push((b) => b.delete(m.doc(this.partsCol(nodeId), partDocId(i))))
        }
      }
      for (const nodeId of plan.remove) {
        const old = knownParts.get(nodeId) ?? 0
        for (let i = 0; i < old; i++) tasks.push((b) => b.delete(m.doc(this.partsCol(nodeId), partDocId(i))))
      }

      for (let i = 0; i < tasks.length; i += BATCH_LIMIT) {
        const batch = m.writeBatch(this.db!)
        for (const t of tasks.slice(i, i + BATCH_LIMIT)) t(batch)
        await batch.commit()
      }

      const nextKnown = new Map<string, string>()
      const nextParts = new Map<string, number>()
      for (const n of nodes) {
        if (n.type === 'file' && n.content) {
          nextKnown.set(n.id, n.content)
          nextParts.set(n.id, plan.put.find((p) => p.nodeId === n.id)?.parts.length ?? knownParts.get(n.id) ?? 0)
        }
      }
      this.fsKnown = nextKnown
      this.fsKnownParts = nextParts
    } catch (e) {
      throw toStorageError(e)
    }
  }

  private async removeFs(): Promise<void> {
    const m = this.fs()
    try {
      const metaSnap = await m.getDoc(this.metaRef())
      const tasks: ((b: import('firebase/firestore').WriteBatch) => void)[] = []
      if (metaSnap.exists()) {
        const meta = metaSnap.data() as CloudFsMeta
        for (const n of meta.nodes ?? []) {
          for (let i = 0; i < (n.parts ?? 0); i++) {
            tasks.push((b) => b.delete(m.doc(this.partsCol(n.id), partDocId(i))))
          }
        }
      }
      tasks.push((b) => b.delete(this.metaRef()))
      for (let i = 0; i < tasks.length; i += BATCH_LIMIT) {
        const batch = m.writeBatch(this.db!)
        for (const t of tasks.slice(i, i + BATCH_LIMIT)) t(batch)
        await batch.commit()
      }
      this.fsKnown = new Map()
      this.fsKnownParts = new Map()
    } catch (e) {
      throw toStorageError(e)
    }
  }
}
