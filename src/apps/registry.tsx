import { lazy } from 'react'
import {
  CalendarDays,
  Calculator,
  Files,
  Globe,
  Settings,
  Store,
  StickyNote,
  Terminal,
} from 'lucide-react'
import type { AppId, AppMeta } from '../types'

const FilesApp = lazy(() => import('./files/FilesApp'))
const NotesApp = lazy(() => import('./notes/NotesApp'))
const CalendarApp = lazy(() => import('./calendar/CalendarApp'))
const TerminalApp = lazy(() => import('./terminal/TerminalApp'))
const SettingsApp = lazy(() => import('./settings/SettingsApp'))
const StoreApp = lazy(() => import('./store/StoreApp'))
const BrowserApp = lazy(() => import('./browser/BrowserApp'))
const CalculatorApp = lazy(() => import('./calculator/CalculatorApp'))

export const REGISTRY: AppMeta[] = [
  {
    id: 'files',
    name: 'NEXUS Files',
    desc: 'Gerenciador de arquivos com pastas, upload, download e editor de texto.',
    category: 'Produtividade',
    icon: Files,
    component: FilesApp,
    defaultSize: { w: 760, h: 500 },
    minSize: { w: 420, h: 280 },
    free: true,
  },
  {
    id: 'notes',
    name: 'NEXUS Notes',
    desc: 'Notas com tags, fixação, cores e busca local.',
    category: 'Produtividade',
    icon: StickyNote,
    component: NotesApp,
    defaultSize: { w: 720, h: 460 },
    minSize: { w: 380, h: 260 },
    free: true,
  },
  {
    id: 'calendar',
    name: 'NEXUS Calendar',
    desc: 'Agenda mensal com eventos, datas e lembretes persistidos.',
    category: 'Organização',
    icon: CalendarDays,
    component: CalendarApp,
    defaultSize: { w: 760, h: 520 },
    minSize: { w: 440, h: 320 },
    free: true,
  },
  {
    id: 'terminal',
    name: 'NEXUS Terminal',
    desc: 'Console sandbox com comandos seguros no sistema de arquivos virtual.',
    category: 'Sistema',
    icon: Terminal,
    component: TerminalApp,
    defaultSize: { w: 680, h: 420 },
    minSize: { w: 380, h: 260 },
    free: true,
  },
  {
    id: 'settings',
    name: 'NEXUS Settings',
    desc: 'Conta, temas, papéis de parede, armazenamento e dados.',
    category: 'Sistema',
    icon: Settings,
    component: SettingsApp,
    defaultSize: { w: 720, h: 520 },
    minSize: { w: 420, h: 300 },
    free: true,
  },
  {
    id: 'store',
    name: 'NEXUS Store',
    desc: 'Catálogo dos aplicativos instaláveis — 100% gratuito, sem assinatura.',
    category: 'Sistema',
    icon: Store,
    component: StoreApp,
    defaultSize: { w: 760, h: 520 },
    minSize: { w: 440, h: 320 },
    free: true,
  },
  {
    id: 'browser',
    name: 'NEXUS Browser',
    desc: 'Navegador interno com favoritos e busca; abertura externa para sites com restrição de frame.',
    category: 'Internet',
    icon: Globe,
    component: BrowserApp,
    defaultSize: { w: 820, h: 540 },
    minSize: { w: 460, h: 320 },
    free: true,
  },
  {
    id: 'calculator',
    name: 'Calculadora',
    desc: 'Calculadora básica com suporte a teclado.',
    category: 'Ferramentas',
    icon: Calculator,
    component: CalculatorApp,
    defaultSize: { w: 340, h: 540 },
    minSize: { w: 280, h: 420 },
    free: true,
  },
]

export const APP_MAP = Object.fromEntries(REGISTRY.map((a) => [a.id, a])) as Record<AppId, AppMeta>
