import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import { usePersistedState } from '../../core/usePersistedState'
import { StorageGate } from '../../core/StorageGate'
import { useNotify } from '../../core/notify/NotifyContext'
import { addMonths, dayNumber, monthMatrix, monthTitle, todayKey } from './date.utils'

export interface CalEvent {
  id: string
  title: string
  dateKey: string
  time: string
  color: string
  description: string
  createdAt: number
}

const COLORS = ['#6366f1', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#a78bfa']
const DOW = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

function makeId(): string {
  return `ev-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export default function CalendarApp() {
  const [events, setEvents, ready] = usePersistedState<CalEvent[]>('calendar.events', () => [])
  const [today] = useState(() => new Date())
  const [cursor, setCursor] = useState(() => ({ y: today.getFullYear(), m: today.getMonth() }))
  const [selectedKey, setSelectedKey] = useState(todayKey())
  const [modal, setModal] = useState<{ mode: 'new' | 'edit'; event?: CalEvent } | null>(null)
  const notify = useNotify()

  const cells = useMemo(() => monthMatrix(cursor.y, cursor.m), [cursor])
  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>()
    for (const e of events) {
      const list = map.get(e.dateKey) ?? []
      list.push(e)
      map.set(e.dateKey, list)
    }
    for (const list of map.values()) list.sort((a, b) => a.time.localeCompare(b.time))
    return map
  }, [events])

  const dayEvents = byDay.get(selectedKey) ?? []
  const ev = modal?.event ?? null

  function openNew(dateKey: string) {
    setModal({
      mode: 'new',
      event: { id: makeId(), title: '', dateKey, time: '09:00', color: COLORS[0], description: '', createdAt: Date.now() },
    })
  }

  function save() {
    if (!modal?.event) return
    const draft = modal.event
    const title = draft.title.trim()
    if (!title) {
      notify.notify({ kind: 'error', title: 'Título obrigatório' })
      return
    }
    // Sem data válida o evento sumiria do calendário: bloqueia em vez de gravar invisível.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.dateKey) || Number.isNaN(new Date(draft.dateKey + 'T12:00:00').getTime())) {
      notify.notify({ kind: 'error', title: 'Data inválida', body: 'Escolha uma data no formato correto.' })
      return
    }
    const ev: CalEvent = { ...draft, title, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time) ? draft.time : '00:00' }
    if (modal.mode === 'new') {
      setEvents((prev) => [...(prev ?? []), ev])
      notify.notify({ kind: 'success', title: 'Evento criado', body: ev.title })
    } else {
      setEvents((prev) => (prev ?? []).map((e) => (e.id === ev.id ? ev : e)))
      notify.notify({ kind: 'success', title: 'Evento atualizado' })
    }
    setModal(null)
  }

  function remove() {
    if (!modal?.event) return
    setEvents((prev) => (prev ?? []).filter((e) => e.id !== modal.event!.id))
    setModal(null)
    notify.notify({ kind: 'warn', title: 'Evento removido' })
  }

  if (!ready) return <StorageGate keys={['calendar.events']} />

  return (
    <div className="nx-app">
      <div className="nx-app-toolbar">
        <button className="nx-btn nx-btn-sm" onClick={() => setCursor({ y: today.getFullYear(), m: today.getMonth() })}>
          Hoje
        </button>
        <button className="nx-btn nx-btn-sm" onClick={() => setCursor((c) => { const n = addMonths(new Date(c.y, c.m, 1), -1); return { y: n.getFullYear(), m: n.getMonth() } })}>
          <ChevronLeft size={14} />
        </button>
        <strong style={{ minWidth: 150, textAlign: 'center', textTransform: 'capitalize' }}>
          {monthTitle(cursor.y, cursor.m)}
        </strong>
        <button className="nx-btn nx-btn-sm" onClick={() => setCursor((c) => { const n = addMonths(new Date(c.y, c.m, 1), 1); return { y: n.getFullYear(), m: n.getMonth() } })}>
          <ChevronRight size={14} />
        </button>
        <span style={{ flex: 1 }} />
        <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={() => openNew(selectedKey)}>
          <Plus size={14} /> Novo evento
        </button>
      </div>
      <div className="nx-app-body" style={{ flexDirection: 'column' }}>
        <div style={{ padding: '10px 14px 0' }}>
          <div className="nx-cal-grid">
            {DOW.map((d) => (
              <div key={d} className="nx-cal-dow">{d}</div>
            ))}
            {cells.map((key, i) => {
              if (!key) return <div key={`e${i}`} className="nx-cal-cell other" style={{ cursor: 'default' }} />
              const list = byDay.get(key) ?? []
              const isToday = key === todayKey()
              return (
                <div
                  key={key}
                  className={`nx-cal-cell ${isToday ? 'today' : ''} ${selectedKey === key ? 'active' : ''}`}
                  onClick={() => setSelectedKey(key)}
                  onDoubleClick={() => openNew(key)}
                >
                  <div className="d">{dayNumber(key)}</div>
                  {list.slice(0, 2).map((e) => (
                    <div key={e.id} className="nx-cal-ev" style={{ background: `${e.color}33`, color: e.color }}>
                      {e.time} {e.title}
                    </div>
                  ))}
                  {list.length > 2 && <div className="nx-cal-ev">+{list.length - 2} mais</div>}
                </div>
              )
            })}
          </div>
        </div>
        <div style={{ padding: 14 }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--text-dim)', textTransform: 'uppercase' }}>
            Agenda de {new Date(selectedKey + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </h3>
          {dayEvents.length === 0 && <div className="nx-empty">Nenhum evento neste dia. Clique duas vezes em um dia para criar.</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {dayEvents.map((e) => (
              <div key={e.id} className="nx-card" style={{ display: 'flex', gap: 12, alignItems: 'center' }} onClick={() => setModal({ mode: 'edit', event: e })}>
                <span style={{ width: 10, height: 34, borderRadius: 6, background: e.color }} />
                <div style={{ flex: 1 }}>
                  <strong>{e.title}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{e.time}{e.description ? ` · ${e.description}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {modal && ev && (
        <div className="nx-modal-backdrop" onClick={() => setModal(null)}>
          <div className="nx-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
              <strong>{modal.mode === 'new' ? 'Novo evento' : 'Editar evento'}</strong>
              <span style={{ flex: 1 }} />
              <button className="nx-iconbtn" onClick={() => setModal(null)}><X size={16} /></button>
            </div>
            <label className="nx-label">Título</label>
            <input className="nx-input" value={ev.title} onChange={(e) => setModal({ ...modal, event: { ...ev, title: e.target.value } })} />
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <label className="nx-label">Data</label>
                <input className="nx-input" type="date" value={ev.dateKey} onChange={(e) => setModal({ ...modal, event: { ...ev, dateKey: e.target.value } })} />
              </div>
              <div style={{ width: 130 }}>
                <label className="nx-label">Horário</label>
                <input className="nx-input" type="time" value={ev.time} onChange={(e) => setModal({ ...modal, event: { ...ev, time: e.target.value } })} />
              </div>
            </div>
            <label className="nx-label">Cor</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {COLORS.map((c) => (
                <button key={c} onClick={() => setModal({ ...modal, event: { ...ev, color: c } })} style={{ width: 22, height: 22, borderRadius: 7, background: c, border: ev.color === c ? '2px solid var(--text)' : '1px solid var(--border)', cursor: 'pointer' }} />
              ))}
            </div>
            <label className="nx-label">Descrição</label>
            <textarea className="nx-input" rows={3} value={ev.description} onChange={(e) => setModal({ ...modal, event: { ...ev, description: e.target.value } })} />
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button className="nx-btn nx-btn-primary" onClick={save}>Salvar</button>
              {modal.mode === 'edit' && (
                <button className="nx-btn nx-btn-danger" onClick={remove}><Trash2 size={14} /> Excluir</button>
              )}
              <span style={{ flex: 1 }} />
              <button className="nx-btn" onClick={() => setModal(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
