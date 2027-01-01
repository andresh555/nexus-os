import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  /** Texto alternativo para estados de carregamento (ex.: abrindo o perfil). */
  message?: string
  error?: string | null
  onRetry?: () => void
}

export default function BootScreen({ message, error, onRetry }: Props) {
  if (error) {
    return (
      <div className="nx-boot" role="alert" aria-label="Falha ao iniciar">
        <div className="nx-boot-logo" style={{ background: 'var(--danger, #ef4444)' }}>!</div>
        <AlertTriangle size={22} style={{ color: 'var(--warning)' }} />
        <div className="nx-boot-error">
          <strong>Não foi possível abrir seu armazenamento</strong>
          <p>{error}</p>
          {onRetry && (
            <button className="nx-btn nx-btn-primary nx-btn-sm" onClick={onRetry}>
              <RefreshCw size={13} /> Tentar novamente
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="nx-boot" role="status" aria-label="Carregando NEXUS OS">
      <div className="nx-boot-logo">N</div>
      <div className="nx-boot-bar"><i /></div>
      <small>{message ?? 'NEXUS OS · inicializando ambiente seguro'}</small>
    </div>
  )
}
