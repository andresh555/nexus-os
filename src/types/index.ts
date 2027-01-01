import type { LucideIcon } from 'lucide-react'
import type { ComponentType, LazyExoticComponent } from 'react'

export type ThemeId = 'aurora' | 'midnight' | 'ocean' | 'sunset' | 'light' | 'mono'

export interface SettingsData {
  theme: ThemeId
  wallpaper: string
  accent: string
  iconSize: number
  taskbarLabels: boolean
  userName: string
}

export interface UserProfile {
  uid: string
  name: string
  email?: string
  provider: 'firebase' | 'local'
  emailVerified?: boolean
}

export type AppId =
  | 'files'
  | 'notes'
  | 'calendar'
  | 'terminal'
  | 'settings'
  | 'store'
  | 'browser'
  | 'calculator'

export interface WindowState {
  id: string
  appId: AppId
  title: string
  x: number
  y: number
  w: number
  h: number
  z: number
  status: 'normal' | 'minimized' | 'maximized'
  prev?: { x: number; y: number; w: number; h: number }
  payload?: Record<string, unknown>
}

export interface AppProps {
  payload?: Record<string, unknown>
}

export interface AppMeta {
  id: AppId
  name: string
  desc: string
  category: string
  icon: LucideIcon
  component: LazyExoticComponent<ComponentType<AppProps>>
  defaultSize: { w: number; h: number }
  minSize: { w: number; h: number }
  /** Todos os apps do NEXUS OS são gratuitos (flag explicita para a Store). */
  free: true
}
