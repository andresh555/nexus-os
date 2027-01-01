import { useMemo, useState } from 'react'
import { Cloud, GitBranch, Pin, PinOff, Play, Search, ShieldCheck } from 'lucide-react'
import type { AppId, AppProps } from '../../types'
import { REGISTRY } from '../registry'
import { useWm } from '../../core/wm/WmContext'
import { usePersistedState } from '../../core/usePersistedState'

export default function StoreApp(_props: AppProps) {
  const { openApp } = useWm()
  const [installed, setInstalled] = usePersistedState<Record<string, boolean>>(
    'store.installed',
    () => Object.fromEntries(REGISTRY.map((a) => [a.id, true])),
  )
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('Todos')

  const cats = ['Todos', ...Array.from(new Set(REGISTRY.map((a) => a.category)))]
  const list = useMemo(
    () =>
      REGISTRY.filter(
        (a) =>
          (cat === 'Todos' || a.category === cat) &&
          (!q.trim() || `${a.name} ${a.desc}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [q, cat],
  )

  function toggle(id: AppId) {
    setInstalled((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
  }

  return (
    <div className="nx-app">
      <div className="nx-app-toolbar">
        <ShieldCheck size={16} color="var(--success)" />
        <strong>NEXUS Store — 100% gratuito, sem assinatura e sem cartão de crédito</strong>
        <span style={{ flex: 1 }} />
        <input
          className="nx-input"
          style={{ maxWidth: 220 }}
          placeholder="Buscar aplicativos…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="nx-app-toolbar" style={{ borderBottom: 'none' }}>
        {cats.map((c) => (
          <button
            key={c}
            className={`nx-btn nx-btn-sm ${cat === c ? 'nx-btn-primary' : ''}`}
            onClick={() => setCat(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="nx-app-main" style={{ overflow: 'auto' }}>
        <div className="nx-grid-cards">
          {list.map((a) => {
            const Icon = a.icon
            const on = installed[a.id] ?? true
            return (
              <div key={a.id} className="nx-card nx-store-card">
                <div className="head">
                  <span className="ic"><Icon size={22} /></span>
                  <div style={{ flex: 1 }}>
                    <strong>{a.name}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{a.category}</div>
                  </div>
                  <span className="nx-price-free">Grátis</span>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-dim)', margin: 0, minHeight: 36 }}>{a.desc}</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={() => openApp(a.id)}>
                    <Play size={13} /> Abrir
                  </button>
                  <button className="nx-btn nx-btn-sm" onClick={() => toggle(a.id)} title="Mostrar/ocultar atalho na área de trabalho">
                    {on ? <PinOff size={13} /> : <Pin size={13} />}
                    {on ? 'Remover atalho' : 'Adicionar atalho'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        <h3 style={{ margin: '22px 0 10px', fontSize: 13, textTransform: 'uppercase', color: 'var(--text-dim)' }}>
          Infraestrutura gratuita utilizada
        </h3>
        <div className="nx-grid-cards">
          <div className="nx-card" style={{ fontSize: 12.5 }}>
            <GitBranch size={18} style={{ marginBottom: 8 }} />
            <strong>GitHub Pages</strong>
            <p style={{ color: 'var(--text-dim)', margin: '6px 0 0' }}>Hospedagem estática pública gratuita, com build via Actions.</p>
          </div>
          <div className="nx-card" style={{ fontSize: 12.5 }}>
            <Cloud size={18} style={{ marginBottom: 8 }} />
            <strong>Firebase Spark</strong>
            <p style={{ color: 'var(--text-dim)', margin: '6px 0 0' }}>Auth e Firestore na cota gratuita; sem cartão e sem cobrança automática.</p>
          </div>
          <div className="nx-card" style={{ fontSize: 12.5 }}>
            <Search size={18} style={{ marginBottom: 8 }} />
            <strong>Build em CI</strong>
            <p style={{ color: 'var(--text-dim)', margin: '6px 0 0' }}>Vite compila os arquivos estáticos no GitHub Actions; não há servidor próprio.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
