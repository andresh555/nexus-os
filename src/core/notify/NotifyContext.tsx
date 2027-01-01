import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, XCircle, X } from 'lucide-react'

export type ToastKind = 'info' | 'success' | 'warn' | 'error'

export interface Toast {
  id: number
  kind: ToastKind
  title: string
  body?: string
}

interface NotifyCtx {
  toasts: Toast[]
  notify: (t: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
}

const Ctx = createContext<NotifyCtx | null>(null)
let seq = 1

export const TOAST_ICONS = {
  info: Info,
  success: CheckCircle2,
  warn: AlertTriangle,
  error: XCircle,
} as const

export function NotifyProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const dismiss = useCallback((id: number) => {
    setToasts((ts) => ts.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = seq++
      setToasts((ts) => [...ts.slice(-4), { ...t, id }])
      window.setTimeout(() => dismiss(id), 4600)
    },
    [dismiss],
  )

  const value = useMemo(() => ({ toasts, notify, dismiss }), [toasts, notify, dismiss])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useNotify(): NotifyCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useNotify fora do NotifyProvider')
  return c
}

export function ToastStack() {
  const { toasts, dismiss } = useNotify()
  return (
    <div className="nx-toasts" role="status" aria-live="polite">
      {toasts.map((t) => {
        const Icon = TOAST_ICONS[t.kind]
        return (
          <div className="nx-toast" key={t.id}>
            <span className="ic"><Icon size={18} /></span>
            <div style={{ flex: 1 }}>
              <div className="tt">{t.title}</div>
              {t.body && <div className="bd">{t.body}</div>}
            </div>
            <button className="nx-iconbtn x" onClick={() => dismiss(t.id)} aria-label="Fechar notificação">
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
