import { useEffect, useState, type CSSProperties } from 'react'
import { NotifyProvider, ToastStack } from '../core/notify/NotifyContext'
import { WmProvider, useWm } from '../core/wm/WmContext'
import { SettingsProvider, useSettings } from '../core/settings/SettingsContext'
import { usePersistedState } from '../core/usePersistedState'
import { REGISTRY } from '../apps/registry'
import { wallpaperById } from '../core/theme/wallpapers'
import type { AppMeta } from '../types'
import WindowFrame from './WindowFrame'
import Taskbar from './Taskbar'
import StartMenu from './StartMenu'
import SearchPalette from './SearchPalette'

function DesktopIcon({
  app,
  size,
  labels,
  onOpen,
}: {
  app: AppMeta
  size: number
  labels: boolean
  onOpen: () => void
}) {
  const [sel, setSel] = useState(false)
  const Icon = app.icon
  return (
    <div
      className={`nx-dicon ${sel ? 'sel' : ''}`}
      style={{ width: size + 46 }}
      onClick={(e) => {
        e.stopPropagation()
        setSel(true)
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onOpen()
      }}
    >
      <span className="ic" style={{ width: size, height: size }}>
        <Icon size={Math.round(size * 0.52)} />
      </span>
      {labels && <span className="lb">{app.name}</span>}
    </div>
  )
}

function DesktopInner() {
  const { settings } = useSettings()
  const { windows, openApp } = useWm()
  const [installed] = usePersistedState<Record<string, boolean>>(
    'store.installed',
    () => Object.fromEntries(REGISTRY.map((a) => [a.id, true])),
  )
  const [startOpen, setStartOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
      if (e.key === 'Escape') setStartOpen(false)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const wall = wallpaperById(settings.wallpaper)
  const icons = REGISTRY.filter((a) => installed[a.id] ?? true)

  return (
    <div
      className="nx-desktop"
      data-theme={settings.theme}
      style={{ '--accent': settings.accent } as CSSProperties}
      onClick={() => setStartOpen(false)}
    >
      <div className="nx-wallpaper" style={{ background: wall.css }} />

      <div className="nx-desktop-icons">
        {icons.map((a) => (
          <DesktopIcon key={a.id} app={a} size={settings.iconSize} labels={settings.taskbarLabels} onOpen={() => openApp(a.id)} />
        ))}
      </div>

      {windows.map((w) => (
        <WindowFrame key={w.id} win={w} />
      ))}

      <ToastStack />
      <Taskbar onToggleStart={() => setStartOpen((v) => !v)} onOpenPalette={() => setPaletteOpen(true)} />
      {startOpen && (
        <StartMenu onClose={() => setStartOpen(false)} onOpenPalette={() => { setStartOpen(false); setPaletteOpen(true) }} />
      )}
      {paletteOpen && <SearchPalette onClose={() => setPaletteOpen(false)} />}
    </div>
  )
}

export default function Desktop() {
  return (
    <NotifyProvider>
      <WmProvider>
        <SettingsProvider>
          <DesktopInner />
        </SettingsProvider>
      </WmProvider>
    </NotifyProvider>
  )
}
