import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, CloudOff, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { useStorage } from '../core/storage/StorageContext'
import { useStorageHealth } from '../core/usePersistedState'
import { useNotify } from '../core/notify/NotifyContext'

export const KEY_LABELS: Record<string, string> = {
  settings: 'Preferências',
  'fs.nodes': 'Arquivos',
  'fs.cwd': 'Pasta atual',
  'notes.items': 'Notas',
  'calendar.events': 'Agenda',
  'terminal.history': 'Histórico do terminal',
  'store.installed': 'Atalhos da área de trabalho',
}

export function keyLabel(key: string): string {
  return KEY_LABELS[key] ?? key
}

/**
 * Indicador de salvamento da barra de tarefas.
 * - "Salvando…" enquanto há alterações pendentes ou em gravação;
 * - "Salvo" após a confirmação do armazenamento;
 * - "Não salvo" (com aviso) quando alguma gravação/leitura falha, com opção
 *   de tentar novamente. Os dados editados continuam em memória.
 */
export default function SaveIndicator() {
  const storage = useStorage()
  const health = useStorageHealth()
  const notify = useNotify()
  const [open, setOpen] = useState(false)
  const lastErrorSig = useRef('')

  useEffect(() => {
    const sig = health.issues.map((i) => `${i.key}:${i.phase}:${i.error.code}`).join('|')
    if (health.phase === 'error' && sig && sig !== lastErrorSig.current) {
      lastErrorSig.current = sig
      const first = health.issues[0]
      notify.notify({
        kind: 'error',
        title: first.phase === 'load' ? 'Falha ao carregar dados' : 'Falha ao salvar — alterações não confirmadas',
        body: `${keyLabel(first.key)}: ${first.error.message}`,
      })
    } else if (health.phase !== 'error') {
      lastErrorSig.current = ''
    }
  }, [health, notify])

  const phase = health.phase
  const count = health.issues.length
  const label =
    phase === 'error' ? (count > 1 ? `Não salvo (${count})` : 'Não salvo') : phase === 'saving' ? 'Salvando…' : 'Salvo'
  const title =
    phase === 'error'
      ? 'Há dados que não foram confirmados no armazenamento. Clique para ver detalhes.'
      : phase === 'saving'
        ? 'Há alterações sendo gravadas.'
        : 'Todos os dados foram gravados.'

  return (
    <div className="nx-save-wrap">
      <button
        className={`nx-save-pill nx-save-${phase}`}
        onClick={() => setOpen((v) => !v)}
        title={title}
        aria-label={`Estado do salvamento: ${label}`}
        aria-expanded={open}
      >
        {phase === 'error' ? (
          <AlertTriangle size={13} />
        ) : phase === 'saving' ? (
          <Loader2 size={13} className="nx-spin" />
        ) : phase === 'saved' ? (
          <Check size={13} />
        ) : (
          <CloudOff size={13} style={{ opacity: 0.75 }} />
        )}
        <span className="lbl">{label}</span>
      </button>

      {open && (
        <div className="nx-save-panel" role="dialog" aria-label="Detalhes do salvamento">
          <div className="hd">
            <strong>Salvamento</strong>
            <button className="nx-btn nx-btn-sm nx-btn-ghost" onClick={() => setOpen(false)}>
              Fechar
            </button>
          </div>
          <div className="sub">{storage.adapter.label}</div>

          {health.issues.length === 0 && (
            <div className="ok">
              {phase === 'saving'
                ? `Gravando ${health.pendingKeys.length} conjunto(s): ${health.pendingKeys.map(keyLabel).join(', ')}…`
                : 'Tudo confirmado no armazenamento.'}
              {health.lastSavedAt && (
                <div className="ts">Último salvamento: {new Date(health.lastSavedAt).toLocaleTimeString('pt-BR')}</div>
              )}
            </div>
          )}

          {health.issues.map((issue) => (
            <div className="issue" key={`${issue.key}-${issue.phase}`}>
              <div className="tt">
                <AlertTriangle size={13} /> {keyLabel(issue.key)} — {issue.phase === 'load' ? 'leitura' : 'gravação'}
              </div>
              <div className="bd">{issue.error.message}</div>
              <div className="acts">
                <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={() => void storage.retry(issue.key)}>
                  <RefreshCw size={12} /> Tentar novamente
                </button>
                {issue.phase === 'load' && (
                  <button
                    className="nx-btn nx-btn-sm"
                    onClick={() => {
                      if (window.confirm(`Descartar os dados ilegíveis de "${issue.key}" e recomeçar este conjunto?`)) {
                        void storage.resetKey(issue.key)
                      }
                    }}
                  >
                    <Trash2 size={12} /> Redefinir
                  </button>
                )}
              </div>
            </div>
          ))}
          {health.issues.length > 1 && (
            <button className="nx-btn nx-btn-sm" onClick={() => void storage.retryAll()}>
              <RefreshCw size={12} /> Tentar novamente em todos
            </button>
          )}
        </div>
      )}
    </div>
  )
}
