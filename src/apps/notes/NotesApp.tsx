import { useEffect, useMemo, useState } from 'react'
import { Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import type { AppProps } from '../../types'
import { usePersistedState } from '../../core/usePersistedState'
import { StorageGate } from '../../core/StorageGate'
import { useNotify } from '../../core/notify/NotifyContext'

export interface NoteItem {
  id: string
  title: string
  body: string
  tags: string[]
  pinned: boolean
  color: string
  createdAt: number
  updatedAt: number
}

const PALETTE = ['transparent', '#6366f1', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#a78bfa']

function makeId(): string {
  return `note-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export default function NotesApp({ payload }: AppProps) {
  const [notes, setNotes, ready] = usePersistedState<NoteItem[]>('notes.items', () => [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const notify = useNotify()

  const selected = notes.find((n) => n.id === selectedId) ?? null

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = notes.filter(
      (n) =>
        !term ||
        n.title.toLowerCase().includes(term) ||
        n.body.toLowerCase().includes(term) ||
        n.tags.some((t) => t.toLowerCase().includes(term)),
    )
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
  }, [notes, q])

  useEffect(() => {
    if (payload && typeof payload.noteId === 'string') setSelectedId(payload.noteId)
  }, [payload])

  function create() {
    const n: NoteItem = {
      id: makeId(),
      title: '',
      body: '',
      tags: [],
      pinned: false,
      color: 'transparent',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    setNotes((prev) => [n, ...(prev ?? [])])
    setSelectedId(n.id)
  }

  function patch(p: Partial<NoteItem>) {
    if (!selected) return
    setNotes((prev) => (prev ?? []).map((n) => (n.id === selected.id ? { ...n, ...p, updatedAt: Date.now() } : n)))
  }

  function remove() {
    if (!selected) return
    if (!window.confirm(`Excluir a nota "${selected.title || 'sem título'}"?`)) return
    setNotes((prev) => (prev ?? []).filter((n) => n.id !== selected.id))
    setSelectedId(null)
    notify.notify({ kind: 'warn', title: 'Nota excluída' })
  }

  const words = selected ? selected.body.split(/\s+/).filter(Boolean).length : 0

  if (!ready) return <StorageGate keys={['notes.items']} />

  return (
    <div className="nx-app">
      <div className="nx-app-toolbar">
        <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={create}>
          <Plus size={14} /> Nova nota
        </button>
        <span style={{ flex: 1 }} />
        <span className="nx-badge">{notes.length} nota(s)</span>
      </div>
      <div className="nx-app-body">
        <div className="nx-app-side">
          <div style={{ position: 'relative', marginBottom: 8 }}>
            <Search size={13} style={{ position: 'absolute', left: 9, top: 9, opacity: 0.6 }} />
            <input
              className="nx-input"
              style={{ paddingLeft: 28 }}
              placeholder="Buscar notas…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="nx-note-list">
            {filtered.map((n) => (
              <div
                key={n.id}
                className={`nx-note-row ${selectedId === n.id ? 'active' : ''}`}
                onClick={() => setSelectedId(n.id)}
              >
                <div className="tt" style={{ borderLeft: `3px solid ${n.color === 'transparent' ? 'var(--accent)' : n.color}`, paddingLeft: 8 }}>
                  {n.pinned && <Pin size={11} style={{ marginRight: 5, verticalAlign: -1 }} />}
                  {n.title || 'Nota sem título'}
                </div>
                <div className="p">{n.body || 'Sem conteúdo'}</div>
              </div>
            ))}
            {filtered.length === 0 && <div className="nx-empty">Nenhuma nota encontrada.</div>}
          </div>
        </div>
        <div className="nx-app-main">
          {!selected ? (
            <div className="nx-empty">
              <p>Selecione uma nota ou crie uma nova.</p>
              <button className="nx-btn nx-btn-primary" onClick={create}>
                <Plus size={14} /> Criar nota
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                <input
                  className="nx-input"
                  style={{ fontWeight: 600, fontSize: 15 }}
                  placeholder="Título da nota"
                  value={selected.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
                <button
                  className="nx-btn nx-btn-sm"
                  onClick={() => patch({ pinned: !selected.pinned })}
                  title={selected.pinned ? 'Desafixar' : 'Fixar'}
                >
                  {selected.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                </button>
                <button className="nx-btn nx-btn-sm nx-btn-danger" onClick={remove}>
                  <Trash2 size={14} />
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    title="Cor da nota"
                    onClick={() => patch({ color: c })}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      background: c === 'transparent' ? 'var(--panel-2)' : c,
                      border: selected.color === c ? '2px solid var(--text)' : '1px solid var(--border)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
                <input
                  className="nx-input"
                  style={{ maxWidth: 240, marginLeft: 8 }}
                  placeholder="Tags separadas por vírgula"
                  value={selected.tags.join(', ')}
                  onChange={(e) =>
                    patch({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })
                  }
                />
              </div>
              <textarea
                className="nx-note-editor"
                placeholder="Escreva sua ideia…"
                value={selected.body}
                onChange={(e) => patch({ body: e.target.value })}
                style={{ background: selected.color === 'transparent' ? 'transparent' : `${selected.color}22` }}
              />
              <div style={{ marginTop: 10, display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--text-faint)' }}>
                <span>{words} palavra(s)</span>
                <span>Editada em {new Date(selected.updatedAt).toLocaleString('pt-BR')}</span>
                {selected.tags.map((t) => (
                  <span key={t} className="nx-badge">#{t}</span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
