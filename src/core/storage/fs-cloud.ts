import type { FsNode } from '../../apps/files/fs.service'

/**
 * Regras puras de como o sistema de arquivos virtual é guardado no Firestore.
 *
 * Estrutura (nada de "todos os arquivos em um único documento"):
 *
 *   users/{uid}/fs/meta                → metadados de todos os nós (sem conteúdo)
 *   users/{uid}/fs/files/{nodeId}/parts/{índice}  → conteúdo do arquivo em partes
 *
 * - O documento de metadados jamais carrega conteúdo de arquivo.
 * - Cada arquivo tem seus próprios documentos de parte, com no máximo
 *   PART_MAX_CHARS caracteres cada (bem abaixo do limite de 1 MiB do Firestore).
 * - Ao salvar, só os arquivos cujo conteúdo mudou são reescritos.
 */

/** Máximo de caracteres por parte (≈ 400 KB em UTF-8 na pior hipótese). */
export const PART_MAX_CHARS = 400_000
/** Máximo de caracteres do conteúdo de um único arquivo (20 partes). */
export const FILE_MAX_CHARS = 8_000_000
/** Margem de segurança para documentos comuns (limite do Firestore: 1 MiB). */
export const DOC_MAX_BYTES = 900_000

export interface CloudFsMetaNode {
  id: string
  parentId: string | null
  name: string
  type: 'folder' | 'file'
  mime?: string
  /** Tamanho do conteúdo em caracteres (0 quando vazio). */
  size: number
  /** Quantidade de partes de conteúdo (0 quando não há conteúdo). */
  parts: number
  createdAt: number
  updatedAt: number
}

export interface CloudFsMeta {
  v: 1
  nodes: CloudFsMetaNode[]
  updatedAt: number
}

export interface CloudFsPlan {
  meta: CloudFsMeta
  /** Arquivos cujo conteúdo precisa ser (re)gravado, já dividido em partes. */
  put: { nodeId: string; parts: string[] }[]
  /** Arquivos cujo conteúdo precisa ser apagado (nó removido ou conteúdo esvaziado). */
  remove: string[]
}

/** Divide o conteúdo em partes sem quebrar pares substitutos (emoji, por exemplo). */
export function splitContent(content: string, max = PART_MAX_CHARS): string[] {
  if (!content) return []
  const parts: string[] = []
  let start = 0
  while (start < content.length) {
    let end = Math.min(content.length, start + max)
    if (end < content.length) {
      const code = content.charCodeAt(end - 1)
      if (code >= 0xd800 && code <= 0xdbff && end - 1 > start) end -= 1
    }
    parts.push(content.slice(start, end))
    start = end
  }
  return parts
}

export function joinParts(parts: string[]): string {
  return parts.join('')
}

export function partCount(content: string | undefined): number {
  if (!content) return 0
  return Math.ceil(content.length / PART_MAX_CHARS)
}

export function buildCloudMeta(nodes: FsNode[], now = Date.now()): CloudFsMeta {
  return {
    v: 1,
    updatedAt: now,
    nodes: nodes.map((n) => {
      const meta: CloudFsMetaNode = {
        id: n.id,
        parentId: n.parentId,
        name: n.name,
        type: n.type,
        size: n.type === 'file' && n.content ? n.content.length : 0,
        parts: n.type === 'file' ? partCount(n.content) : 0,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
      }
      if (n.mime) meta.mime = n.mime
      return meta
    }),
  }
}

/**
 * Planeja a gravação: compara com o último conteúdo conhecido (`known`,
 * nodeId → conteúdo) e só inclui o que mudou.
 */
export function planFsWrite(nodes: FsNode[], known: Map<string, string>, now = Date.now()): CloudFsPlan {
  const put: CloudFsPlan['put'] = []
  const remove: string[] = []
  const live = new Map<string, FsNode>()
  for (const n of nodes) {
    if (n.type === 'file' && n.content) live.set(n.id, n)
  }
  for (const [nodeId, node] of live) {
    const content = node.content ?? ''
    if (known.get(nodeId) !== content) put.push({ nodeId, parts: splitContent(content) })
  }
  for (const nodeId of known.keys()) {
    if (!live.has(nodeId)) remove.push(nodeId)
  }
  return { meta: buildCloudMeta(nodes, now), put, remove }
}

export function assembleFsNodes(meta: CloudFsMeta, contents: Map<string, string>): FsNode[] {
  const nodes: FsNode[] = []
  for (const m of meta.nodes) {
    const node: FsNode = {
      id: m.id,
      parentId: m.parentId,
      name: m.name,
      type: m.type,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }
    if (m.mime) node.mime = m.mime
    if (m.type === 'file') {
      const content = contents.get(m.id)
      if (typeof content === 'string') node.content = content
      else if (m.parts > 0) node.content = ''
      else node.content = ''
    }
    nodes.push(node)
  }
  return nodes
}

/** Nomes de documento das partes em ordem crescente (000000, 000001…). */
export function partDocId(index: number): string {
  return String(index).padStart(6, '0')
}

export function byteLengthOf(value: unknown): number {
  try {
    const json = JSON.stringify(value) ?? ''
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length
    return json.length * 2
  } catch {
    return Number.POSITIVE_INFINITY
  }
}
