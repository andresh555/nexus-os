import type { StorageAdapter } from './adapter'
import { LocalAdapter } from './local.adapter'
import { FirebaseAdapter } from './firebase.adapter'
import type { FirebaseAppConfig } from '../auth/types'
import type { UserProfile } from '../../types'
import { StorageError, toStorageError } from './errors'
import { KNOWN_KEYS, isKnownKey, schemaFor } from './schema'

/** Atraso da gravação em lote (a cada tecla só uma gravação depois da pausa). */
export const SAVE_DEBOUNCE_MS = 250

export const BACKUP_FORMAT = 'nexus-os-backup'
export const BACKUP_VERSION = 2

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT
  version: number
  app: string
  exportedAt: string
  profile: { name: string; provider: string }
  data: Record<string, unknown>
  warnings: string[]
}

export interface RestoreReport {
  imported: number
  removed: number
  ignored: string[]
  warnings: string[]
}

export interface KeySnapshot<T = unknown> {
  /** Os dados já foram lidos do armazenamento (com ou sem sucesso). */
  loaded: boolean
  /** Os dados estão prontos para uso (lidos e válidos). */
  ready: boolean
  value: T | undefined
  hasValue: boolean
  error: StorageError | null
  /** Existe alteração ainda não confirmada no armazenamento. */
  saving: boolean
  savedAt: number | null
}

export interface StorageIssue {
  key: string
  phase: 'load' | 'save'
  error: StorageError
}

export interface StorageHealth {
  phase: 'idle' | 'saving' | 'saved' | 'error'
  pendingKeys: string[]
  issues: StorageIssue[]
  lastSavedAt: number | null
}

interface Entry {
  loaded: boolean
  loading: Promise<void> | null
  loadError: StorageError | null
  /** Último valor desejado (inclui alterações ainda não confirmadas). */
  value: unknown
  hasValue: boolean
  /** Incrementa a cada alteração em memória. */
  rev: number
  /** Última revisão confirmada no armazenamento. */
  savedRev: number
  timer: ReturnType<typeof setTimeout> | null
  chain: Promise<void>
  writing: boolean
  writeError: StorageError | null
  savedAt: number | null
  subs: Set<() => void>
  unwatch: (() => void) | null
}

function newEntry(): Entry {
  return {
    loaded: false,
    loading: null,
    loadError: null,
    value: undefined,
    hasValue: false,
    rev: 0,
    savedRev: 0,
    timer: null,
    chain: Promise.resolve(),
    writing: false,
    writeError: null,
    savedAt: null,
    subs: new Set(),
    unwatch: null,
  }
}

const SAFE_KEY = /^[a-z0-9][a-z0-9._-]{0,60}$/i
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

/**
 * Ponto único de persistência do perfil.
 *
 * - Cada chave tem UM estado em memória compartilhado por todos os
 *   componentes que usam a mesma chave (Files e Terminal veem o mesmo fs.nodes).
 * - Alterações são aplicadas em cima do valor mais recente (sem closures velhas)
 *   e gravadas em fila: nunca há duas gravações simultâneas da mesma chave, e
 *   uma gravação antiga jamais sobrescreve uma mais nova.
 * - O debounce vive aqui (não no componente): fechar uma janela ou trocar de
 *   tela não descarta a gravação; `flush()` grava imediatamente o que está pendente.
 * - Falhas são guardadas por chave e expostas em `getHealth()`; o valor editado
 *   continua em memória e pode ser reenviado com `retry()`.
 */
export class StorageService {
  readonly adapter: StorageAdapter
  readonly profile: UserProfile

  private entries = new Map<string, Entry>()
  private healthSubs = new Set<() => void>()
  private healthCache: StorageHealth | null = null
  private closed = false
  private restoring = false
  private unloadHandler: (() => void) | null = null
  private visibilityHandler: (() => void) | null = null
  private savedTimer: ReturnType<typeof setTimeout> | null = null

  constructor(profile: UserProfile, config: FirebaseAppConfig | null, adapter?: StorageAdapter) {
    this.profile = profile
    this.adapter = adapter ?? (config ? new FirebaseAdapter(config, profile.uid) : new LocalAdapter(profile.uid))
  }

  async init(): Promise<void> {
    await this.adapter.init()
    if (typeof window !== 'undefined' && !this.unloadHandler) {
      // Fechar a aba/navegar: grava agora o que estava no debounce.
      this.unloadHandler = () => {
        void this.flush()
      }
      this.visibilityHandler = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void this.flush()
      }
      window.addEventListener('pagehide', this.unloadHandler)
      window.addEventListener('beforeunload', this.unloadHandler)
      document.addEventListener('visibilitychange', this.visibilityHandler)
    }
  }

  private e(key: string): Entry {
    let entry = this.entries.get(key)
    if (!entry) {
      entry = newEntry()
      this.entries.set(key, entry)
    }
    return entry
  }

  // -------------------------------------------------------------------------
  // Assinaturas
  // -------------------------------------------------------------------------

  subscribeKey(key: string, cb: () => void): () => void {
    const entry = this.e(key)
    entry.subs.add(cb)
    return () => entry.subs.delete(cb)
  }

  subscribeHealth(cb: () => void): () => void {
    this.healthSubs.add(cb)
    return () => this.healthSubs.delete(cb)
  }

  private notifyKey(entry: Entry): void {
    entry.subs.forEach((cb) => {
      try {
        cb()
      } catch {
        /* um assinante com erro não pode derrubar a persistência */
      }
    })
  }

  private notifyHealth(): void {
    this.healthCache = null
    this.healthSubs.forEach((cb) => {
      try {
        cb()
      } catch {
        /* idem */
      }
    })
  }

  private touch(entry: Entry): void {
    this.notifyKey(entry)
    this.notifyHealth()
  }

  // -------------------------------------------------------------------------
  // Leitura / hidratação
  // -------------------------------------------------------------------------

  /** Carrega a chave uma única vez (idempotente). Em falha, guarda o erro e não marca como carregada. */
  ensureLoaded(key: string): Promise<void> {
    const entry = this.e(key)
    if (entry.loaded) return Promise.resolve()
    if (entry.loading) return entry.loading

    entry.loading = (async () => {
      try {
        const raw = await this.adapter.get<unknown>(key)
        if (this.closed) return
        if (raw === null || raw === undefined) {
          entry.value = undefined
          entry.hasValue = false
        } else {
          const schema = schemaFor(key)
          if (schema) {
            const result = schema.validate(raw)
            if (!result.ok) {
              entry.loadError = new StorageError(
                'corrupt',
                `Os dados de "${key}" foram encontrados, mas não puderam ser interpretados (${result.reason}). O conteúdo original foi preservado.`,
              )
              entry.loaded = false
              return
            }
            entry.value = result.value
            entry.hasValue = true
          } else {
            entry.value = raw
            entry.hasValue = true
          }
        }
        entry.loadError = null
        entry.loaded = true
        entry.rev = 0
        entry.savedRev = 0
        if (!entry.unwatch && this.adapter.watch) {
          try {
            entry.unwatch = this.adapter.watch(key, (v) => this.applyExternal(key, v))
          } catch {
            /* observação entre abas é opcional */
          }
        }
      } catch (err) {
        entry.loadError = toStorageError(err, `Não foi possível carregar "${key}".`)
        entry.loaded = false
      } finally {
        entry.loading = null
        this.touch(entry)
      }
    })()
    return entry.loading
  }

  /** Alteração vinda de outra aba (evento storage). Ignorada se houver alteração local pendente. */
  private applyExternal(key: string, raw: unknown): void {
    const entry = this.e(key)
    if (!entry.loaded || entry.loadError) return
    if (entry.rev > entry.savedRev || entry.writing) return // alteração local mais nova prevalece
    if (raw === null || raw === undefined) {
      entry.value = undefined
      entry.hasValue = false
    } else {
      const schema = schemaFor(key)
      if (schema) {
        const r = schema.validate(raw)
        if (!r.ok) return
        entry.value = r.value
      } else {
        entry.value = raw
      }
      entry.hasValue = true
    }
    entry.savedAt = Date.now()
    this.touch(entry)
  }

  isReady(key: string): boolean {
    const entry = this.entries.get(key)
    return Boolean(entry && entry.loaded && !entry.loadError)
  }

  getSnapshot<T>(key: string): KeySnapshot<T> {
    const entry = this.entries.get(key)
    if (!entry) {
      return { loaded: false, ready: false, value: undefined, hasValue: false, error: null, saving: false, savedAt: null }
    }
    return {
      loaded: entry.loaded,
      ready: entry.loaded && !entry.loadError,
      value: (entry.hasValue ? entry.value : undefined) as T | undefined,
      hasValue: entry.hasValue,
      error: entry.loadError ?? entry.writeError,
      saving: entry.loaded && (entry.rev > entry.savedRev || entry.writing || entry.timer !== null),
      savedAt: entry.savedAt,
    }
  }

  listKeys(prefix = ''): Promise<string[]> {
    return this.adapter.listKeys(prefix)
  }

  /** Leitura assíncrona coerente com o cache (usada por código fora de hooks). */
  async get<T>(key: string): Promise<T | null> {
    await this.ensureLoaded(key)
    const entry = this.e(key)
    if (entry.loadError) throw entry.loadError
    return entry.hasValue ? (entry.value as T) : null
  }

  // -------------------------------------------------------------------------
  // Escrita
  // -------------------------------------------------------------------------

  /**
   * Aplica uma alteração em memória e agenda a gravação.
   * Retorna false quando os dados ainda não foram carregados (gravar agora
   * sobrescreveria dados que ainda não chegaram) ou quando o serviço está fechado.
   */
  stage<T>(key: string, next: T | ((prev: T | undefined) => T)): boolean {
    if (this.closed || this.restoring) return false
    const entry = this.e(key)
    if (!entry.loaded || entry.loadError) return false

    const current = (entry.hasValue ? entry.value : undefined) as T | undefined
    const resolved = typeof next === 'function' ? (next as (p: T | undefined) => T)(current) : next
    if (resolved === undefined) return false
    if (Object.is(resolved, current)) return true

    entry.value = resolved
    entry.hasValue = true
    entry.rev++
    entry.writeError = null

    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      entry.timer = null
      void this.enqueueWrite(key)
    }, SAVE_DEBOUNCE_MS)
    this.touch(entry)
    return true
  }

  /** Agenda a gravação do estado atual (se pendente). A fila garante ordem. */
  private enqueueWrite(key: string): Promise<void> {
    const entry = this.e(key)
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    if (entry.rev <= entry.savedRev) return entry.chain

    const rev = entry.rev
    const value = entry.value
    const run = entry.chain.then(async () => {
      // Se uma revisão mais nova já foi gravada antes desta (não deveria ocorrer
      // por causa da fila), não regrava por cima.
      if (rev <= entry.savedRev) return
      entry.writing = true
      this.touch(entry)
      try {
        if (!entry.hasValue) {
          await this.adapter.remove(key)
        } else {
          await this.adapter.set(key, value)
        }
        entry.savedRev = Math.max(entry.savedRev, rev)
        entry.savedAt = Date.now()
        entry.writeError = null
        this.armSavedIdle()
      } catch (err) {
        entry.writeError = toStorageError(err, `Não foi possível salvar "${key}".`)
      } finally {
        entry.writing = false
        this.touch(entry)
      }
    })
    entry.chain = run.catch(() => undefined)
    return run
  }

  private armSavedIdle(): void {
    if (this.savedTimer) clearTimeout(this.savedTimer)
    this.savedTimer = setTimeout(() => {
      this.savedTimer = null
      this.notifyHealth()
    }, 2600)
  }

  /** Grava imediatamente as alterações pendentes de uma chave (ou de todas). */
  async flush(key?: string): Promise<void> {
    const keys = key ? [key] : Array.from(this.entries.keys())
    await Promise.all(keys.map((k) => this.drain(k)))
  }

  private async drain(key: string): Promise<void> {
    const entry = this.entries.get(key)
    if (!entry) return
    for (let guard = 0; guard < 25; guard++) {
      if (!entry.loaded || entry.loadError) return
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
        void this.enqueueWrite(key)
      } else if (entry.rev > entry.savedRev && !entry.writing && !entry.writeError) {
        void this.enqueueWrite(key)
      }
      const chain = entry.chain
      await chain
      if (entry.writing || entry.timer) continue
      if (entry.rev > entry.savedRev && !entry.writeError) continue
      break
    }
  }

  /** Grava e, se a gravação falhou, rejeita com o StorageError correspondente. */
  async whenSaved(key: string): Promise<void> {
    await this.drain(key)
    const entry = this.e(key)
    if (entry.writeError) throw entry.writeError
  }

  /** Gravação imediata (sem debounce). Usada por importação/limpeza. */
  async set<T>(key: string, value: T): Promise<void> {
    const entry = this.e(key)
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    const prevValue = entry.value
    const prevHasValue = entry.hasValue
    entry.value = value
    entry.hasValue = true
    entry.rev++
    const rev = entry.rev
    const run = entry.chain.then(async () => {
      if (rev <= entry.savedRev) return
      entry.writing = true
      this.touch(entry)
      try {
        await this.adapter.set(key, value)
        entry.savedRev = Math.max(entry.savedRev, rev)
        entry.savedAt = Date.now()
        entry.writeError = null
      } catch (err) {
        entry.writeError = toStorageError(err, `Não foi possível salvar "${key}".`)
        // desfaz apenas se nada mais novo foi escrito nesse meio-tempo
        if (entry.rev === rev) {
          entry.value = prevValue
          entry.hasValue = prevHasValue
        }
        throw entry.writeError
      } finally {
        entry.writing = false
        this.touch(entry)
      }
    })
    entry.chain = run.catch(() => undefined)
    return run
  }

  async remove(key: string): Promise<void> {
    const entry = this.e(key)
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    await this.adapter.remove(key)
    entry.value = undefined
    entry.hasValue = false
    entry.rev++
    entry.savedRev = entry.rev
    entry.writeError = null
    this.touch(entry)
  }

  // -------------------------------------------------------------------------
  // Saúde / recuperação de falhas
  // -------------------------------------------------------------------------

  getHealth(): StorageHealth {
    if (this.healthCache) return this.healthCache
    const issues: StorageIssue[] = []
    const pendingKeys: string[] = []
    let lastSavedAt: number | null = null
    for (const [key, entry] of this.entries) {
      if (entry.loadError) issues.push({ key, phase: 'load', error: entry.loadError })
      else if (entry.writeError) issues.push({ key, phase: 'save', error: entry.writeError })
      if (entry.loaded && (entry.rev > entry.savedRev || entry.writing || entry.timer)) pendingKeys.push(key)
      if (entry.savedAt !== null && (lastSavedAt === null || entry.savedAt > lastSavedAt)) lastSavedAt = entry.savedAt
    }
    let phase: StorageHealth['phase'] = 'idle'
    if (issues.length > 0) phase = 'error'
    else if (pendingKeys.length > 0) phase = 'saving'
    else if (lastSavedAt !== null && Date.now() - lastSavedAt < 2500) phase = 'saved'
    this.healthCache = { phase, pendingKeys, issues, lastSavedAt }
    return this.healthCache
  }

  /** Tenta novamente carregar (erro de leitura) ou gravar (erro de escrita) uma chave. */
  async retry(key: string): Promise<void> {
    const entry = this.e(key)
    if (entry.loadError) {
      entry.loadError = null
      entry.loaded = false
      this.touch(entry)
      await this.ensureLoaded(key)
      return
    }
    if (entry.writeError) {
      entry.writeError = null
      this.touch(entry)
      await this.drain(key)
    }
  }

  async retryAll(): Promise<void> {
    const keys = Array.from(this.entries.keys())
    await Promise.all(keys.map((k) => this.retry(k)))
  }

  /**
   * Descarta o conteúdo de uma chave e volta ao estado inicial (usado quando
   * os dados estão corrompidos e o usuário opta por recomeçar aquela chave).
   */
  async resetKey(key: string): Promise<void> {
    const entry = this.e(key)
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    await entry.chain
    try {
      await this.adapter.remove(key)
    } catch (err) {
      throw toStorageError(err)
    }
    entry.value = undefined
    entry.hasValue = false
    entry.loadError = null
    entry.writeError = null
    entry.loaded = true
    entry.rev = 0
    entry.savedRev = 0
    this.touch(entry)
  }

  // -------------------------------------------------------------------------
  // Backup
  // -------------------------------------------------------------------------

  /** Exporta todos os dados do perfil em um envelope versionado. */
  async createBackup(): Promise<BackupEnvelope> {
    await this.flush()
    const warnings: string[] = []
    const keys = await this.adapter.listKeys('')
    const data: Record<string, unknown> = {}
    for (const key of keys) {
      if (!isKnownKey(key)) {
        warnings.push(`Conjunto desconhecido ignorado: "${key}".`)
        continue
      }
      const entry = this.entries.get(key)
      try {
        let raw: unknown
        if (entry && entry.loaded && !entry.loadError && entry.hasValue) raw = entry.value
        else raw = await this.adapter.get(key)
        if (raw === null || raw === undefined) continue
        const result = schemaFor(key)!.validate(raw)
        if (!result.ok) {
          warnings.push(`"${key}" está inválido e ficou fora do backup (${result.reason}).`)
          continue
        }
        data[key] = result.value
      } catch (err) {
        const se = toStorageError(err)
        warnings.push(`"${key}" não pôde ser lido (${se.code}) e ficou fora do backup.`)
      }
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      app: 'NEXUS OS',
      exportedAt: new Date().toISOString(),
      profile: { name: this.profile.name, provider: this.profile.provider },
      data,
      warnings,
    }
  }

  /** Compatível com a versão anterior: devolve apenas o mapa de dados. */
  async exportAll(): Promise<Record<string, unknown>> {
    return (await this.createBackup()).data
  }

  /**
   * Restaura um backup (envelope v2 ou mapa simples da v1) de forma validada e
   * com rollback: ou tudo é aplicado, ou nada muda.
   */
  async restoreBackup(input: unknown): Promise<RestoreReport> {
    if (this.restoring) throw new StorageError('invalid', 'Já existe uma importação em andamento.')
    const { data, ignored } = parseBackupInput(input)
    const warnings: string[] = []
    const validated: Record<string, unknown> = {}
    for (const key of Object.keys(data)) {
      if (!isKnownKey(key)) {
        ignored.push(key)
        continue
      }
      const result = schemaFor(key)!.validate(data[key])
      if (!result.ok) {
        throw new StorageError('invalid', `Backup inválido em "${key}": ${result.reason}. Nada foi alterado.`)
      }
      if (result.repaired) warnings.push(`"${key}" foi importado com ajustes de normalização.`)
      validated[key] = result.value
    }
    if (Object.keys(validated).length === 0) {
      throw new StorageError('invalid', 'O arquivo não contém dados reconhecidos do NEXUS OS. Nada foi alterado.')
    }

    this.restoring = true
    try {
      await this.flush()
      const currentKeys = (await this.adapter.listKeys('')).filter(isKnownKey)
      const snapshot = new Map<string, unknown>()
      for (const key of new Set([...currentKeys, ...Object.keys(validated)])) {
        try {
          snapshot.set(key, await this.adapter.get(key))
        } catch {
          snapshot.set(key, undefined) // ilegível: não há como restaurar depois
        }
      }

      const written: string[] = []
      const removed: string[] = []
      try {
        for (const key of KNOWN_KEYS) {
          if (Object.prototype.hasOwnProperty.call(validated, key)) {
            await this.adapter.set(key, validated[key])
            written.push(key)
          } else if (currentKeys.includes(key)) {
            await this.adapter.remove(key)
            removed.push(key)
          }
        }
      } catch (err) {
        // Rollback best-effort: devolve o que existia antes.
        for (const key of written) {
          const prev = snapshot.get(key)
          try {
            if (prev === null || prev === undefined) await this.adapter.remove(key)
            else await this.adapter.set(key, prev)
          } catch {
            /* continua tentando as demais */
          }
        }
        for (const key of removed) {
          const prev = snapshot.get(key)
          if (prev === null || prev === undefined) continue
          try {
            await this.adapter.set(key, prev)
          } catch {
            /* idem */
          }
        }
        throw toStorageError(err, 'Falha ao importar o backup; os dados anteriores foram restaurados.')
      }

      await this.reloadEntries()
      return { imported: written.length, removed: removed.length, ignored, warnings }
    } finally {
      this.restoring = false
      this.notifyHealth()
    }
  }

  /** Recarrega do armazenamento todas as chaves que já estavam em uso. */
  private async reloadEntries(): Promise<void> {
    const keys = Array.from(this.entries.keys())
    for (const key of keys) {
      const entry = this.e(key)
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
      }
      await entry.chain
      entry.loaded = false
      entry.loading = null
      entry.loadError = null
      entry.writeError = null
      entry.value = undefined
      entry.hasValue = false
      entry.rev = 0
      entry.savedRev = 0
      this.touch(entry)
    }
    await Promise.all(keys.map((k) => this.ensureLoaded(k)))
  }

  /** Compatível com a versão anterior: importa o mapa sem validação de esquema. */
  async importAll(data: Record<string, unknown>): Promise<number> {
    let n = 0
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue
      await this.set(k, v)
      n++
    }
    return n
  }

  async clearAll(): Promise<void> {
    await this.flush()
    const keys = await this.adapter.listKeys('')
    for (const key of keys) await this.adapter.remove(key)
    for (const entry of this.entries.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
      }
      entry.value = undefined
      entry.hasValue = false
      entry.loaded = true
      entry.loadError = null
      entry.writeError = null
      entry.rev++
      entry.savedRev = entry.rev
      this.touch(entry)
    }
  }

  /** Encerra o serviço da sessão: grava o que está pendente e para de observar. */
  async close(): Promise<void> {
    if (this.closed) return
    await this.flush()
    this.closed = true
    for (const entry of this.entries.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
      }
      try {
        entry.unwatch?.()
      } catch {
        /* ignorado */
      }
      entry.unwatch = null
    }
    if (this.savedTimer) {
      clearTimeout(this.savedTimer)
      this.savedTimer = null
    }
    if (typeof window !== 'undefined' && this.unloadHandler) {
      window.removeEventListener('pagehide', this.unloadHandler)
      window.removeEventListener('beforeunload', this.unloadHandler)
      this.unloadHandler = null
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler)
      this.visibilityHandler = null
    }
    this.healthSubs.clear()
  }
}

// ---------------------------------------------------------------------------
// Backup: leitura/normalização do arquivo (função pura, testável)
// ---------------------------------------------------------------------------

export function parseBackupInput(input: unknown): { data: Record<string, unknown>; ignored: string[]; version: number } {
  let obj: unknown = input
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input)
    } catch {
      throw new StorageError('invalid', 'O arquivo não é um JSON válido. Nada foi alterado.')
    }
  }
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new StorageError('invalid', 'O arquivo não tem o formato de um backup do NEXUS OS. Nada foi alterado.')
  }
  const rec = obj as Record<string, unknown>
  let data: Record<string, unknown>
  let version = 1

  if ('format' in rec || ('version' in rec && 'data' in rec)) {
    if (rec.format !== BACKUP_FORMAT) {
      throw new StorageError('invalid', 'Este arquivo não foi gerado pelo NEXUS OS. Nada foi alterado.')
    }
    if (typeof rec.version !== 'number' || rec.version < 1 || rec.version > BACKUP_VERSION) {
      throw new StorageError('invalid', `Versão de backup não suportada (${String(rec.version)}). Nada foi alterado.`)
    }
    if (typeof rec.data !== 'object' || rec.data === null || Array.isArray(rec.data)) {
      throw new StorageError('invalid', 'Backup sem bloco de dados válido. Nada foi alterado.')
    }
    version = rec.version
    data = rec.data as Record<string, unknown>
  } else {
    // Formato antigo: mapa direto chave → valor.
    data = rec
  }

  const clean: Record<string, unknown> = {}
  const ignored: string[] = []
  for (const key of Object.keys(data)) {
    if (!SAFE_KEY.test(key) || FORBIDDEN_KEYS.has(key)) {
      ignored.push(key)
      continue
    }
    if (!isKnownKey(key)) {
      ignored.push(key)
      continue
    }
    clean[key] = data[key]
  }
  return { data: clean, ignored, version }
}
