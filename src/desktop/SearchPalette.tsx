import { useEffect, useMemo, useState } from 'react'
import { FileText, Folder, Globe, NotebookPen, Search } from 'lucide-react'
import { REGISTRY } from '../apps/registry'
import { useWm } from '../core/wm/WmContext'
import { queryApps, queryFiles, queryNotes, type SearchResult } from '../core/search'
import { usePersistedState } from '../core/usePersistedState'
import type { NoteItem } from '../apps/notes/NotesApp'
import { initialFs, type FsNode } from '../apps/files/fs.service'
import type { AppId } from '../types'

export default function SearchPalette({ onClose }: { onClose: () => void }) {
  const { openApp } = useWm()
  const [q, setQ] = useState('')
  // Estado compartilhado com Notes/Files: a busca enxerga até alterações ainda
  // dentro do debounce de gravação (antes lia o armazenamento direto e podia
  // ver dados desatualizados).
  const [notes] = usePersistedState<NoteItem[]>('notes.items', () => [])
  const [nodes] = usePersistedState<FsNode[]>('fs.nodes', initialFs)
  const [active, setActive] = useState(0)

  const groups = useMemo(() => {
    if (!q.trim()) return { apps: [] as SearchResult[], notes: [] as SearchResult[], files: [] as SearchResult[] }
    return { apps: queryApps(q, REGISTRY), notes: queryNotes(q, notes), files: queryFiles(q, nodes) }
  }, [q, notes, nodes])

  const flat = useMemo(
    () => [...groups.apps, ...groups.notes, ...groups.files],
    [groups],
  )
  const total = flat.length

  useEffect(() => setActive(0), [q])

  function run(r: SearchResult) {
    if (r.kind === 'app') openApp(r.id as AppId)
    else if (r.kind === 'note') openApp('notes', { noteId: r.id })
    else openApp('files', { fileId: r.id, folderId: r.payload?.folderId as string | undefined })
    onClose()
  }

  function iconFor(r: SearchResult) {
    if (r.kind === 'app') return <Globe size={15} />
    if (r.kind === 'note') return <NotebookPen size={15} />
    return groups.files.find((f) => f.id === r.id)?.subtitle === 'Pasta' ? <Folder size={15} /> : <FileText size={15} />
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      onClose()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (total > 0) setActive((i) => (i + 1) % total)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (total > 0) setActive((i) => (i - 1 + total) % total)
      return
    }
    if (e.key === 'Enter' && total > 0) run(flat[Math.min(active, total - 1)])
  }

  return (
    <div className="nx-palette" onPointerDown={(e) => e.stopPropagation()}>
      <div style={{ position: 'relative' }}>
        <Search size={15} style={{ position: 'absolute', left: 16, top: 15, opacity: 0.55 }} />
        <input
          autoFocus
          placeholder="Pesquisar no NEXUS OS — aplicativos, notas e arquivos… (↑↓ + Enter)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="nx-palette-list">
        {!q.trim() && <div className="nx-empty">Comece digitando para buscar.</div>}
        {q.trim() && total === 0 && <div className="nx-empty">Nenhum resultado para “{q}”.</div>}

        {groups.apps.length > 0 && <div className="nx-palette-cat">Aplicativos</div>}
        {groups.apps.map((r, gi) => (
          <div
            key={`a-${r.id}`}
            className={`nx-palette-row ${active === gi ? 'active' : ''}`}
            onMouseEnter={() => setActive(gi)}
            onClick={() => run(r)}
          >
            <span className="ic">{iconFor(r)}</span>
            <div><div className="tt">{r.title}</div><div className="st">{r.subtitle}</div></div>
          </div>
        ))}

        {groups.notes.length > 0 && <div className="nx-palette-cat">Notas</div>}
        {groups.notes.map((r, ni) => {
          const idx = groups.apps.length + ni
          return (
            <div
              key={`n-${r.id}`}
              className={`nx-palette-row ${active === idx ? 'active' : ''}`}
              onMouseEnter={() => setActive(idx)}
              onClick={() => run(r)}
            >
              <span className="ic">{iconFor(r)}</span>
              <div><div className="tt">{r.title}</div><div className="st">{r.subtitle}</div></div>
            </div>
          )
        })}

        {groups.files.length > 0 && <div className="nx-palette-cat">Arquivos</div>}
        {groups.files.map((r, fi) => {
          const idx = groups.apps.length + groups.notes.length + fi
          return (
            <div
              key={`f-${r.id}`}
              className={`nx-palette-row ${active === idx ? 'active' : ''}`}
              onMouseEnter={() => setActive(idx)}
              onClick={() => run(r)}
            >
              <span className="ic">{iconFor(r)}</span>
              <div><div className="tt">{r.title}</div><div className="st">{r.subtitle}</div></div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
