import { createContext, useCallback, useContext, useMemo, useReducer, type Dispatch, type ReactNode } from 'react'
import { wmReducer, type WmAction } from './reducer'
import { REGISTRY } from '../../apps/registry'
import type { AppId, WindowState } from '../../types'

interface WmCtx {
  windows: WindowState[]
  topId?: string
  openApp: (appId: AppId, payload?: Record<string, unknown>) => void
  dispatch: Dispatch<WmAction>
}

const Ctx = createContext<WmCtx | null>(null)

export function WmProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(wmReducer, { windows: [], topZ: 0 })

  const openApp = useCallback((appId: AppId, payload?: Record<string, unknown>) => {
    const meta = REGISTRY.find((m) => m.id === appId)
    if (!meta) return
    // Ajusta o tamanho à janela do navegador (responsivo): no celular a janela
    // não abre maior que a tela, respeitando o mínimo do aplicativo.
    const aw = typeof window === 'undefined' ? 1200 : window.innerWidth
    const ah = typeof window === 'undefined' ? 700 : window.innerHeight - 46
    let w = Math.min(meta.defaultSize.w, Math.max(meta.minSize.w, aw - 24))
    w = Math.min(w, Math.max(280, aw - 12)) // nunca mais largo que a janela (celular)
    let h = Math.min(meta.defaultSize.h, Math.max(meta.minSize.h, ah - 24))
    h = Math.min(h, Math.max(180, ah - 12))
    const x = Math.max(4, Math.min(Math.max(0, aw - w - 4), 90 + Math.random() * 60))
    const y = Math.max(4, Math.min(Math.max(0, ah - h - 4), 56 + Math.random() * 40))
    dispatch({ type: 'open', appId, title: meta.name, w, h, payload, x, y })
  }, [])

  const topId = useMemo(() => {
    const visible = state.windows.filter((w) => w.status !== 'minimized')
    return [...visible].sort((a, b) => b.z - a.z)[0]?.id
  }, [state.windows])

  const value = useMemo(
    () => ({ windows: state.windows, topId, openApp, dispatch }),
    [state.windows, topId, openApp, dispatch],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useWm(): WmCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useWm fora do WmProvider')
  return c
}
