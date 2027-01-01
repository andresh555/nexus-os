import { Power, Search } from 'lucide-react'
import { REGISTRY } from '../apps/registry'
import { useWm } from '../core/wm/WmContext'
import { useAuth } from '../core/auth/AuthContext'

interface Props {
  onClose: () => void
  onOpenPalette: () => void
}

export default function StartMenu({ onClose, onOpenPalette }: Props) {
  const { openApp } = useWm()
  const { auth, session } = useAuth()

  return (
    <div className="nx-startmenu" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="nx-start-search">
        <Search className="si" size={14} />
        <input
          className="nx-input"
          placeholder="Buscar aplicativos, notas, arquivos…"
          onFocus={onOpenPalette}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
        />
      </div>

      <div className="nx-start-grid">
        {REGISTRY.map((a) => {
          const Icon = a.icon
          return (
            <button
              key={a.id}
              className="nx-start-app"
              onClick={() => {
                openApp(a.id)
                onClose()
              }}
            >
              <span className="ic"><Icon size={20} /></span>
              <span>{a.name.replace('NEXUS ', '')}</span>
            </button>
          )
        })}
      </div>

      <div className="nx-start-footer">
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            background: 'var(--accent)',
            color: 'var(--accent-contrast)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {(session?.profile.name ?? '?').slice(0, 1).toUpperCase()}
        </div>
        <div className="who">
          <div className="n">{session?.profile.name}</div>
          <div className="e">{session?.profile.email ?? 'Modo local — dados neste navegador'}</div>
        </div>
        <button className="nx-iconbtn" title="Sair da conta" onClick={() => void auth.signOut()}>
          <Power size={15} />
        </button>
      </div>
    </div>
  )
}
