import type { ReactNode } from 'react'
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react'
import { useStorage } from './storage/StorageContext'
import { useKeysSnapshot } from './usePersistedState'

/**
 * Porta de entrada dos aplicativos que dependem de dados persistidos.
 * Enquanto os dados não chegam, o app não renderiza controles de edição —
 * evitando que uma ação antes do carregamento sobrescreva dados reais.
 * Se a leitura falhar, mostra o motivo com opções de tentar novamente ou
 * redefinir apenas aquele conjunto.
 */
export function StorageGate({ keys, children }: { keys: string[]; children?: ReactNode }) {
  const storage = useStorage()
  const gate = useKeysSnapshot(keys)
  if (gate.ready) return <>{children}</>

  const failedKey = gate.failedKey
  if (gate.error && failedKey) {
    const reset = async () => {
      if (!window.confirm(`Descartar os dados ilegíveis de "${failedKey}" e recomeçar este conjunto do zero?`)) return
      await storage.resetKey(failedKey).catch(() => undefined)
    }
    return (
      <div className="nx-empty nx-gate" role="alert">
        <AlertTriangle size={26} style={{ color: 'var(--warning)', marginBottom: 8 }} />
        <strong>Não foi possível carregar seus dados</strong>
        <p>{gate.error.message}</p>
        <div className="nx-gate-actions">
          <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={() => void storage.retry(failedKey)}>
            <RefreshCw size={13} /> Tentar novamente
          </button>
          <button className="nx-btn nx-btn-sm" onClick={() => void reset()}>
            <Trash2 size={13} /> Redefinir este conjunto
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="nx-empty nx-gate" role="status" aria-live="polite">
      <span className="nx-spinner" /> Carregando seus dados…
    </div>
  )
}
