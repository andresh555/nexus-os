/**
 * Sistema de arquivos virtual do NEXUS OS (árvore de nós persistida).
 * Funções puras e testáveis; a UI apenas as aplica sobre o estado persistido.
 */

export interface FsNode {
  id: string
  parentId: string | null
  name: string
  type: 'folder' | 'file'
  mime?: string
  /** Texto do arquivo, ou data URL (imagens/binários lidos no navegador). */
  content?: string
  createdAt: number
  updatedAt: number
}

export const ROOT_ID = 'root'

export function makeId(): string {
  return `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function children(nodes: FsNode[], parentId: string): FsNode[] {
  return nodes
    .filter((n) => n.parentId === parentId)
    .sort((a, b) =>
      a.type === b.type ? a.name.localeCompare(b.name, 'pt-BR') : a.type === 'folder' ? -1 : 1,
    )
}

export function findByName(nodes: FsNode[], parentId: string, name: string): FsNode | undefined {
  return nodes.find((n) => n.parentId === parentId && n.name.toLowerCase() === name.toLowerCase())
}

export function uniqueName(nodes: FsNode[], parentId: string, base: string): string {
  if (!findByName(nodes, parentId, base)) return base
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot) : ''
  let i = 2
  while (findByName(nodes, parentId, `${stem} ${i}${ext}`)) i++
  return `${stem} ${i}${ext}`
}

export function validateName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'O nome não pode ficar vazio.'
  if (/[\\/:*?"<>|]/.test(trimmed)) return 'Caracteres inválidos: \\ / : * ? " < > |'
  if (trimmed.length > 80) return 'O nome deve ter no máximo 80 caracteres.'
  return null
}

export function renameNode(nodes: FsNode[], id: string, name: string): FsNode[] {
  return nodes.map((n) => (n.id === id ? { ...n, name, updatedAt: Date.now() } : n))
}

export function removeNode(nodes: FsNode[], id: string): FsNode[] {
  if (id === ROOT_ID) return nodes
  const doomed = new Set<string>([id])
  let changed = true
  while (changed) {
    changed = false
    for (const n of nodes) {
      if (n.parentId && doomed.has(n.parentId) && !doomed.has(n.id)) {
        doomed.add(n.id)
        changed = true
      }
    }
  }
  return nodes.filter((n) => !doomed.has(n.id))
}

export function pathOf(nodes: FsNode[], id: string): { id: string; name: string }[] {
  const parts: { id: string; name: string }[] = []
  let cur = nodes.find((n) => n.id === id)
  let guard = 0
  while (cur && guard++ < 60) {
    parts.unshift({ id: cur.id, name: cur.parentId === null ? 'Este PC' : cur.name })
    cur = cur.parentId ? nodes.find((n) => n.id === cur!.parentId) : undefined
  }
  if (parts.length === 0) parts.push({ id: ROOT_ID, name: 'Este PC' })
  return parts
}

export function moveNode(nodes: FsNode[], id: string, newParentId: string): FsNode[] {
  if (id === ROOT_ID) return nodes
  // Impede ciclos: o destino não pode estar dentro do próprio nó.
  const desc = new Set<string>([id])
  let changed = true
  while (changed) {
    changed = false
    for (const n of nodes) {
      if (n.parentId && desc.has(n.parentId) && !desc.has(n.id)) {
        desc.add(n.id)
        changed = true
      }
    }
  }
  if (desc.has(newParentId)) return nodes
  return nodes.map((n) => (n.id === id ? { ...n, parentId: newParentId, updatedAt: Date.now() } : n))
}

/**
 * Árvore inicial enviada com a primeira execução (bem-vindo ao sistema).
 * Os IDs são FIXOS de propósito: Files e Terminal calculam a mesma árvore
 * inicial antes de a primeira gravação acontecer, então nunca divergem.
 */
export const INITIAL_DOCS_ID = 'dir-documentos'
export const INITIAL_WELCOME_ID = 'file-boas-vindas'

export function initialFs(): FsNode[] {
  const now = Date.now()
  return [
    { id: ROOT_ID, parentId: null, name: 'Este PC', type: 'folder', createdAt: now, updatedAt: now },
    {
      id: INITIAL_DOCS_ID,
      parentId: ROOT_ID,
      name: 'Documentos',
      type: 'folder',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: INITIAL_WELCOME_ID,
      parentId: ROOT_ID,
      name: 'boas-vindas.txt',
      type: 'file',
      mime: 'text/plain',
      createdAt: now,
      updatedAt: now,
      content:
        'Bem-vindo ao NEXUS OS!\n\n• Abra pastas com dois cliques.\n• Crie arquivos de texto pela barra superior.\n• Use o Terminal para comandos como ls, cd, mkdir.\n• Em Configurações você muda tema e papel de parede.\n\nTodos os dados ficam no seu perfil; no modo nuvem, são sincronizados no Firestore.',
    },
  ]
}
