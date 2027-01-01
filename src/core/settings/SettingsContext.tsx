import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import type { SettingsData } from '../../types'
import { usePersistedState } from '../usePersistedState'
import { DEFAULT_SETTINGS } from '../storage/schema'

export const defaultSettings: SettingsData = DEFAULT_SETTINGS

interface SettingsCtx {
  settings: SettingsData
  ready: boolean
  patch: (p: Partial<SettingsData>) => void
  reset: () => void
}

const Ctx = createContext<SettingsCtx | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings, ready] = usePersistedState<SettingsData>('settings', () => DEFAULT_SETTINGS)

  const patch = useCallback(
    (p: Partial<SettingsData>) => {
      // Atualização funcional sobre o estado compartilhado: nunca sobrescreve
      // uma alteração feita por outro componente que usa a mesma chave.
      setSettings((prev) => ({ ...prev, ...p }))
    },
    [setSettings],
  )

  const reset = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS })
  }, [setSettings])

  const value = useMemo(() => ({ settings, ready, patch, reset }), [settings, ready, patch, reset])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSettings(): SettingsCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSettings fora do SettingsProvider')
  return c
}
