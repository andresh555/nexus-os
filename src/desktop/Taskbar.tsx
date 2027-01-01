import { useEffect, useState } from 'react'
import { LayoutGrid, LogOut, Search, Settings } from 'lucide-react'
import { useWm } from '../core/wm/WmContext'
import { useAuth } from '../core/auth/AuthContext'
import { useSettings } from '../core/settings/SettingsContext'
import { APP_MAP } from '../apps/registry'
import SaveIndicator from './SaveIndicator'

interface Props {
  onToggleStart: () => void
  onOpenPalette: () => void
}

export default function Taskbar({ onToggleStart, onOpenPalette }: Props) {
  const { windows, dispatch, openApp, topId } = useWm()
  const { auth } = useAuth()
  const { settings } = useSettings()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(t)
  }, [])

  function clickItem(id: string) {
    const w = windows.find((x) => x.id === id)
    if (!w) return
    if (w.status === 'minimized') dispatch({ type: 'restore', id })
    else if (topId === id) dispatch({ type: 'minimize', id })
    else dispatch({ type: 'focus', id })
  }

  return (
    <div className="nx-taskbar" onClick={(e) => e.stopPropagation()}>
      <button className="nx-tb-start" onClick={onToggleStart} title="Menu Iniciar">
        <LayoutGrid size={17} />
        {settings.taskbarLabels && 'Iniciar'}
      </button>
      <button className="nx-iconbtn" onClick={onOpenPalette} title="Busca global (Ctrl+K)">
        <Search size={16} />
      </button>

      <div className="nx-tb-items">
        {windows.map((w) => {
          const m = APP_MAP[w.appId]
          const Icon = m.icon
          const active = topId === w.id && w.status !== 'minimized'
          return (
            <button key={w.id} className={`nx-tb-item ${active ? 'active' : ''}`} onClick={() => clickItem(w.id)}>
              <Icon size={14} />
              {settings.taskbarLabels && <span className="lbl">{m.name}</span>}
            </button>
          )
        })}
      </div>

      <div className="nx-tb-right">
        <SaveIndicator />
        <button className="nx-iconbtn" title="Configurações" onClick={() => openApp('settings')}>
          <Settings size={16} />
        </button>
        <button className="nx-iconbtn" title="Sair da conta" onClick={() => void auth.signOut()}>
          <LogOut size={15} />
        </button>
        <div className="nx-tb-clock" title="Fuso local do navegador">
          <div className="t1">{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="t2">{now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</div>
        </div>
      </div>
    </div>
  )
}
