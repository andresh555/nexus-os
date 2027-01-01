import type { FsNode } from '../../apps/files/fs.service'
import type { SettingsData, ThemeId } from '../../types'
import { THEMES, WALLPAPERS } from '../theme/wallpapers'

/**
 * Validação e normalização dos dados persistidos.
 * Nada que vem do armazenamento (ou de um backup) é confiado sem passar por
 * aqui: dados de forma inesperada são reparados quando possível e rejeitados
 * (sem sobrescrever o original) quando não há como interpretá-los.
 */

export type Validation<T> = { ok: true; value: T; repaired: boolean } | { ok: false; reason: string }

export interface KeySchema<T = unknown> {
  validate(raw: unknown): Validation<T>
}

type Rec = Record<string, unknown>

function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------

export const DEFAULT_SETTINGS: SettingsData = {
  theme: 'aurora',
  wallpaper: 'aurora-dusk',
  accent: '#6366f1',
  iconSize: 48,
  taskbarLabels: true,
  userName: '',
}

const THEME_IDS = new Set(THEMES.map((t) => t.id))
const WALLPAPER_IDS = new Set(WALLPAPERS.map((w) => w.id))
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/

function validateSettings(raw: unknown): Validation<SettingsData> {
  if (!isRecord(raw)) return { ok: false, reason: 'preferências não são um objeto' }
  let repaired = false
  const pick = <K extends keyof SettingsData>(key: K, valid: boolean, fallback: SettingsData[K]): SettingsData[K] => {
    const v = raw[key as string]
    if (valid) return v as SettingsData[K]
    if (v !== undefined) repaired = true
    return fallback
  }
  const value: SettingsData = {
    theme: pick('theme', typeof raw.theme === 'string' && THEME_IDS.has(raw.theme as ThemeId), DEFAULT_SETTINGS.theme),
    wallpaper: pick('wallpaper', typeof raw.wallpaper === 'string' && WALLPAPER_IDS.has(raw.wallpaper), DEFAULT_SETTINGS.wallpaper),
    accent: pick('accent', typeof raw.accent === 'string' && HEX_COLOR.test(raw.accent), DEFAULT_SETTINGS.accent),
    iconSize: pick(
      'iconSize',
      isFiniteNumber(raw.iconSize) && raw.iconSize >= 32 && raw.iconSize <= 72,
      DEFAULT_SETTINGS.iconSize,
    ),
    taskbarLabels: pick('taskbarLabels', typeof raw.taskbarLabels === 'boolean', DEFAULT_SETTINGS.taskbarLabels),
    userName: pick('userName', typeof raw.userName === 'string', DEFAULT_SETTINGS.userName),
  }
  if (Object.keys(raw).some((k) => !(k in DEFAULT_SETTINGS))) repaired = true
  return { ok: true, value, repaired }
}

// ---------------------------------------------------------------------------
// fs.nodes — árvore do sistema de arquivos virtual
// ---------------------------------------------------------------------------

const FS_NAME_LIMIT = 120

function validateFsNodes(raw: unknown): Validation<FsNode[]> {
  if (!Array.isArray(raw)) return { ok: false, reason: 'lista de arquivos não é uma lista' }

  const now = Date.now()
  const seen = new Set<string>()
  let repaired = false
  const nodes: FsNode[] = []

  for (const item of raw) {
    if (!isRecord(item)) {
      repaired = true
      continue
    }
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const type = item.type === 'folder' || item.type === 'file' ? item.type : null
    const parentId =
      item.parentId === null || item.parentId === undefined
        ? null
        : typeof item.parentId === 'string'
          ? item.parentId
          : null
    if (!id || !name || !type || seen.has(id)) {
      repaired = true
      continue
    }
    if (name.length > FS_NAME_LIMIT) repaired = true
    seen.add(id)
    const node: FsNode = {
      id,
      parentId,
      name: name.slice(0, FS_NAME_LIMIT),
      type,
      createdAt: isFiniteNumber(item.createdAt) ? item.createdAt : now,
      updatedAt: isFiniteNumber(item.updatedAt) ? item.updatedAt : now,
    }
    if (type === 'file') {
      if (typeof item.mime === 'string') node.mime = item.mime
      if (typeof item.content === 'string') node.content = item.content
      else if (item.content !== undefined) repaired = true
    }
    nodes.push(node)
  }

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const root = byId.get('root')
  if (!root || root.type !== 'folder') {
    return { ok: false, reason: 'a raiz do sistema de arquivos ("root") está ausente ou inválida' }
  }
  if (root.parentId !== null) {
    root.parentId = null
    repaired = true
  }

  // Garante que toda pasta/arquivo tenha um pai existente e que não existam ciclos.
  for (const node of nodes) {
    if (node.id === 'root') continue
    if (node.parentId === null || !byId.has(node.parentId) || node.parentId === node.id) {
      node.parentId = 'root'
      repaired = true
    }
  }
  for (const node of nodes) {
    if (node.id === 'root') continue
    let cur: FsNode | undefined = node
    let steps = 0
    while (cur && cur.parentId !== null && steps++ <= nodes.length) {
      if (cur.parentId === node.id) {
        // Ciclo: quebra ligando o nó diretamente à raiz.
        node.parentId = 'root'
        repaired = true
        break
      }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
  }
  return { ok: true, value: nodes, repaired }
}

// ---------------------------------------------------------------------------
// fs.cwd
// ---------------------------------------------------------------------------

function validateFsCwd(raw: unknown): Validation<string> {
  if (typeof raw === 'string' && raw.length > 0) return { ok: true, value: raw, repaired: false }
  return { ok: false, reason: 'diretório atual inválido' }
}

// ---------------------------------------------------------------------------
// notes.items
// ---------------------------------------------------------------------------

export interface NoteShape {
  id: string
  title: string
  body: string
  tags: string[]
  pinned: boolean
  color: string
  createdAt: number
  updatedAt: number
}

function validateNotes(raw: unknown): Validation<NoteShape[]> {
  if (!Array.isArray(raw)) return { ok: false, reason: 'lista de notas não é uma lista' }
  let repaired = false
  const out: NoteShape[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) {
      repaired = true
      continue
    }
    seen.add(item.id)
    const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : []
    if (!Array.isArray(item.tags)) repaired = true
    out.push({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : '',
      body: typeof item.body === 'string' ? item.body : '',
      tags,
      pinned: item.pinned === true,
      color: typeof item.color === 'string' ? item.color : 'transparent',
      createdAt: isFiniteNumber(item.createdAt) ? item.createdAt : 0,
      updatedAt: isFiniteNumber(item.updatedAt) ? item.updatedAt : 0,
    })
  }
  return { ok: true, value: out, repaired }
}

// ---------------------------------------------------------------------------
// calendar.events
// ---------------------------------------------------------------------------

export interface CalEventShape {
  id: string
  title: string
  dateKey: string
  time: string
  color: string
  description: string
  createdAt: number
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/
const TIME_KEY = /^([01]\d|2[0-3]):[0-5]\d$/

function isValidDateKey(key: string): boolean {
  if (!DATE_KEY.test(key)) return false
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

function validateCalendar(raw: unknown): Validation<CalEventShape[]> {
  if (!Array.isArray(raw)) return { ok: false, reason: 'lista de eventos não é uma lista' }
  let repaired = false
  const out: CalEventShape[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) {
      repaired = true
      continue
    }
    // Evento sem data válida não tem onde aparecer no calendário: é descartado
    // (em vez de ficar invisível ocupando espaço).
    if (typeof item.dateKey !== 'string' || !isValidDateKey(item.dateKey)) {
      repaired = true
      continue
    }
    let time = typeof item.time === 'string' && TIME_KEY.test(item.time) ? item.time : ''
    if (!time) {
      if (item.time !== '' && item.time !== undefined) repaired = true
      else if (item.time === '') repaired = true
      time = '00:00'
    }
    seen.add(item.id)
    out.push({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : '',
      dateKey: item.dateKey,
      time,
      color: typeof item.color === 'string' ? item.color : '#6366f1',
      description: typeof item.description === 'string' ? item.description : '',
      createdAt: isFiniteNumber(item.createdAt) ? item.createdAt : 0,
    })
  }
  return { ok: true, value: out, repaired }
}

// ---------------------------------------------------------------------------
// terminal.history / store.installed
// ---------------------------------------------------------------------------

function validateTerminalHistory(raw: unknown): Validation<string[]> {
  if (!Array.isArray(raw)) return { ok: false, reason: 'histórico do terminal não é uma lista' }
  const list = raw.filter((x): x is string => typeof x === 'string')
  const repaired = list.length !== raw.length || list.length > 80
  return { ok: true, value: list.slice(0, 80), repaired }
}

function validateStoreInstalled(raw: unknown): Validation<Record<string, boolean>> {
  if (!isRecord(raw)) return { ok: false, reason: 'atalhos instalados não são um objeto' }
  const out: Record<string, boolean> = {}
  let repaired = false
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'boolean') out[k] = v
    else repaired = true
  }
  return { ok: true, value: out, repaired }
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

export interface SchemaMap {
  settings: KeySchema<SettingsData>
  'fs.nodes': KeySchema<FsNode[]>
  'fs.cwd': KeySchema<string>
  'notes.items': KeySchema<NoteShape[]>
  'calendar.events': KeySchema<CalEventShape[]>
  'terminal.history': KeySchema<string[]>
  'store.installed': KeySchema<Record<string, boolean>>
}

export const KEY_SCHEMAS: SchemaMap = {
  settings: { validate: validateSettings },
  'fs.nodes': { validate: validateFsNodes },
  'fs.cwd': { validate: validateFsCwd },
  'notes.items': { validate: validateNotes },
  'calendar.events': { validate: validateCalendar },
  'terminal.history': { validate: validateTerminalHistory },
  'store.installed': { validate: validateStoreInstalled },
}

export const KNOWN_KEYS: string[] = Object.keys(KEY_SCHEMAS)

/** Chaves aceitas em backup: apenas chaves conhecidas do NEXUS OS. */
export function isKnownKey(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(KEY_SCHEMAS, key)
}

/** Esquema de uma chave (undefined para chaves desconhecidas). */
export function schemaFor(key: string): KeySchema | undefined {
  return isKnownKey(key) ? (KEY_SCHEMAS as unknown as Record<string, KeySchema>)[key] : undefined
}
