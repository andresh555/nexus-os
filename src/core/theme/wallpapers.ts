import type { ThemeId } from '../../types'

export interface Wallpaper {
  id: string
  name: string
  css: string
}

export const WALLPAPERS: Wallpaper[] = [
  {
    id: 'aurora-dusk',
    name: 'Aurora',
    css: 'radial-gradient(1100px 620px at 18% 12%, rgba(99,102,241,.45), transparent 60%), radial-gradient(900px 560px at 85% 82%, rgba(34,211,238,.32), transparent 60%), linear-gradient(160deg,#0b1020 0%,#141a38 55%,#0b2436 100%)',
  },
  {
    id: 'ocean-depth',
    name: 'Profundezas',
    css: 'radial-gradient(900px 500px at 25% 0%, rgba(45,212,191,.35), transparent 60%), linear-gradient(180deg,#06222e 0%,#083a4a 55%,#052033 100%)',
  },
  {
    id: 'sunset-glow',
    name: 'Pôr do sol',
    css: 'radial-gradient(900px 520px at 80% 10%, rgba(251,113,133,.38), transparent 60%), linear-gradient(160deg,#23111d 0%,#451a2e 55%,#2a1438 100%)',
  },
  {
    id: 'forest-mist',
    name: 'Névoa verde',
    css: 'radial-gradient(800px 500px at 30% 20%, rgba(52,211,153,.28), transparent 60%), linear-gradient(160deg,#0c1f18 0%,#123528 55%,#0a1a15 100%)',
  },
  {
    id: 'night-stars',
    name: 'Estrelas',
    css: 'radial-gradient(2px 2px at 12% 22%, #fff 50%, transparent 51%), radial-gradient(2px 2px at 34% 68%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 58% 18%, #c7d2fe 50%, transparent 51%), radial-gradient(2px 2px at 78% 44%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 88% 76%, #a5f3fc 50%, transparent 51%), radial-gradient(2px 2px at 45% 86%, #fff 50%, transparent 51%), linear-gradient(180deg,#05070d 0%,#0b1226 60%,#07131c 100%)',
  },
  {
    id: 'paper-sky',
    name: 'Céu claro',
    css: 'linear-gradient(160deg,#dbe6f7 0%,#eef3fb 55%,#dfe9f5 100%)',
  },
]

export function wallpaperById(id: string): Wallpaper {
  return WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0]
}

export interface ThemeMeta {
  id: ThemeId
  name: string
  dark: boolean
  preview: string
}

export const THEMES: ThemeMeta[] = [
  { id: 'aurora', name: 'Aurora', dark: true, preview: 'linear-gradient(135deg,#6366f1,#22d3ee)' },
  { id: 'midnight', name: 'Meia-noite', dark: true, preview: 'linear-gradient(135deg,#0b1220,#1e293b)' },
  { id: 'ocean', name: 'Oceano', dark: true, preview: 'linear-gradient(135deg,#0f766e,#0891b2)' },
  { id: 'sunset', name: 'Entardecer', dark: true, preview: 'linear-gradient(135deg,#9f1239,#f97316)' },
  { id: 'light', name: 'Claro', dark: false, preview: 'linear-gradient(135deg,#e8edf6,#ffffff)' },
  { id: 'mono', name: 'Monocromo', dark: true, preview: 'linear-gradient(135deg,#1a1b1e,#4b5563)' },
]

export const ACCENT_PRESETS = ['#6366f1', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#a78bfa']
