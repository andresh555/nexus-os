import type { AppMeta } from '../../types'

export interface SearchResult {
  kind: 'app' | 'note' | 'file'
  id: string
  title: string
  subtitle: string
  payload?: Record<string, unknown>
}

export interface NoteLike {
  id: string
  title: string
  body: string
  pinned?: boolean
}

export interface FsNodeLike {
  id: string
  name: string
  type: 'folder' | 'file'
  parentId: string | null
}

function score(haystack: string, q: string): number {
  const h = haystack.toLowerCase()
  const need = q.toLowerCase().trim()
  if (!need) return 0
  if (h === need) return 100
  if (h.startsWith(need)) return 70
  if (h.includes(need)) return 40
  return 0
}

export function queryApps(q: string, apps: AppMeta[]): SearchResult[] {
  return apps
    .map((a) => ({
      r: score(a.name, q) + score(a.desc, q) * 0.6,
      item: { kind: 'app' as const, id: a.id, title: a.name, subtitle: a.desc },
    }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r)
    .map((x) => x.item)
}

export function queryNotes(q: string, notes: NoteLike[]): SearchResult[] {
  return notes
    .map((n) => ({
      r: score(n.title, q) * 1.2 + score(n.body, q) * 0.5,
      item: {
        kind: 'note' as const,
        id: n.id,
        title: n.title || 'Nota sem título',
        subtitle: n.body.slice(0, 70),
        payload: { noteId: n.id },
      },
    }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r)
    .map((x) => x.item)
}

export function queryFiles(q: string, nodes: FsNodeLike[]): SearchResult[] {
  return nodes
    .map((n) => ({
      r: score(n.name, q),
      item: {
        kind: 'file' as const,
        id: n.id,
        title: n.name,
        subtitle: n.type === 'folder' ? 'Pasta' : 'Arquivo',
        payload: { fileId: n.id, folderId: n.parentId ?? undefined },
      },
    }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r)
    .map((x) => x.item)
}
