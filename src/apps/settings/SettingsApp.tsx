import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Database,
  Download,
  Image,
  Info,
  LogOut,
  Palette,
  Trash2,
  Upload,
  User,
} from 'lucide-react'
import type { AppProps } from '../../types'
import { useAuth } from '../../core/auth/AuthContext'
import { useSettings } from '../../core/settings/SettingsContext'
import { useStorage } from '../../core/storage/StorageContext'
import { useNotify } from '../../core/notify/NotifyContext'
import { ACCENT_PRESETS, THEMES, WALLPAPERS } from '../../core/theme/wallpapers'
import { toStorageError } from '../../core/storage/errors'

type SectionId = 'account' | 'appearance' | 'wallpaper' | 'storage' | 'about'

const SECTIONS: { id: SectionId; name: string; icon: typeof User }[] = [
  { id: 'account', name: 'Conta', icon: User },
  { id: 'appearance', name: 'Aparência', icon: Palette },
  { id: 'wallpaper', name: 'Papel de parede', icon: Image },
  { id: 'storage', name: 'Armazenamento', icon: Database },
  { id: 'about', name: 'Sobre', icon: Info },
]

export default function SettingsApp(_props: AppProps) {
  const { auth, session } = useAuth()
  const { settings, patch, reset } = useSettings()
  const storage = useStorage()
  const notify = useNotify()
  const [section, setSection] = useState<SectionId>('account')
  const [name, setName] = useState(session?.profile.name ?? '')
  const [resetEmail, setResetEmail] = useState(session?.profile.email ?? '')
  const [resetMsg, setResetMsg] = useState('')
  const [keyCount, setKeyCount] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    storage
      .listKeys('')
      .then((k) => {
        if (alive) setKeyCount(k.length)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [storage])

  async function exportBackup() {
    try {
      // createBackup grava antes o que está pendente e valida cada conjunto.
      const backup = await storage.createBackup()
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `nexus-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.style.display = 'none'
      // O link precisa estar no DOM e a URL só pode ser revogada depois que o
      // navegador iniciou o download — revogar na mesma hora cancela o arquivo
      // em alguns navegadores (Firefox/Safari).
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      const count = Object.keys(backup.data).length
      if (backup.warnings.length > 0) {
        notify.notify({ kind: 'warn', title: `Backup exportado com ${backup.warnings.length} aviso(s)`, body: backup.warnings.join(' ') })
      } else {
        notify.notify({ kind: 'success', title: 'Backup exportado', body: `${count} conjunto(s) de dados, já gravados e validados.` })
      }
    } catch (e) {
      notify.notify({ kind: 'error', title: 'Falha ao exportar', body: toStorageError(e).message })
    }
  }

  function onImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    const reader = new FileReader()
    reader.onerror = () => notify.notify({ kind: 'error', title: 'Falha ao ler o arquivo' })
    reader.onload = async () => {
      try {
        setBusy(true)
        // Valida tudo antes de escrever; em caso de falha, faz rollback.
        const report = await storage.restoreBackup(String(reader.result))
        const extra = report.ignored.length > 0 ? ` ${report.ignored.length} chave(s) desconhecida(s) ignorada(s).` : ''
        const warn = report.warnings.length > 0 ? ` ${report.warnings.join(' ')}` : ''
        notify.notify({
          kind: report.warnings.length > 0 ? 'warn' : 'success',
          title: `${report.imported} conjunto(s) restaurado(s)`,
          body: `${report.removed} removido(s) por não existirem no backup.${extra}${warn} Recarregando…`,
        })
        // Recarregar garante que todos os apps leiam o backup recém-gravado.
        window.setTimeout(() => window.location.reload(), 900)
      } catch (err) {
        setBusy(false)
        notify.notify({ kind: 'error', title: 'Importação recusada', body: toStorageError(err, 'Use um backup JSON do NEXUS OS.').message })
      }
    }
    reader.readAsText(file)
  }

  async function clearAll() {
    if (!window.confirm('Apagar TODOS os dados deste perfil (arquivos, notas, eventos, preferências)? Esta ação não pode ser desfeita.')) return
    try {
      setBusy(true)
      await storage.clearAll()
      notify.notify({ kind: 'warn', title: 'Dados apagados' })
      window.setTimeout(() => window.location.reload(), 600)
    } catch (e) {
      setBusy(false)
      notify.notify({ kind: 'error', title: 'Não foi possível apagar', body: toStorageError(e).message })
    }
  }

  async function saveName() {
    const trimmed = name.trim()
    if (!trimmed) return
    await auth.updateDisplayName(trimmed)
    patch({ userName: trimmed })
    notify.notify({ kind: 'success', title: 'Nome atualizado' })
  }

  async function requestReset() {
    const r = await auth.sendPasswordReset(resetEmail.trim())
    setResetMsg(r.ok ? 'E-mail de redefinição enviado. Verifique sua caixa de entrada.' : r.error ?? 'Falha ao enviar.')
  }

  return (
    <div className="nx-app">
      <div className="nx-app-body">
        <div className="nx-app-side">
          {SECTIONS.map((s) => (
            <button key={s.id} className={`nx-side-item ${section === s.id ? 'active' : ''}`} onClick={() => setSection(s.id)}>
              <s.icon size={15} /> {s.name}
            </button>
          ))}
        </div>
        <div className="nx-app-main">
          {section === 'account' && (
            <div className="nx-settings-section">
              <h3>Conta</h3>
              <div className="nx-card" style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 16,
                      background: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: 20,
                    }}
                  >
                    {(session?.profile.name ?? '?').slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <strong>{session?.profile.name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      {session?.mode === 'firebase' ? 'Conta Firebase (nuvem)' : 'Perfil local (dados neste navegador)'}
                    </div>
                    {session?.profile.email && (
                      <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>
                        {session.profile.email}
                        {session.profile.emailVerified ? ' · verificado' : ''}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <label className="nx-label">Nome de exibição</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} />
                <button className="nx-btn nx-btn-primary" onClick={saveName}>Salvar</button>
              </div>

              {session?.mode === 'firebase' ? (
                <>
                  <label className="nx-label">Recuperação de acesso</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="nx-input" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} placeholder="e-mail da conta" />
                    <button className="nx-btn" onClick={requestReset}>Enviar e-mail</button>
                  </div>
                  {resetMsg && <div className="nx-login-note">{resetMsg}</div>}
                </>
              ) : (
                <div className="nx-login-note">
                  No modo local não há senha: a entrada é identificada apenas pelo nome e os dados permanecem neste
                  navegador. Para contas com login, senha e dados na nuvem, configure o Firebase em
                  Armazenamento → Modo nuvem.
                </div>
              )}

              <div style={{ marginTop: 18 }}>
                <button className="nx-btn nx-btn-danger" onClick={() => void auth.signOut()}>
                  <LogOut size={14} /> Sair da conta
                </button>
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <div className="nx-settings-section">
              <h3>Tema</h3>
              <div className="nx-theme-tiles">
                {THEMES.map((t) => (
                  <div
                    key={t.id}
                    className={`nx-theme-tile ${settings.theme === t.id ? 'active' : ''}`}
                    onClick={() => patch({ theme: t.id })}
                  >
                    <div className="pv" style={{ background: t.preview }} />
                    <div className="nm">{t.name}</div>
                  </div>
                ))}
              </div>

              <h3 style={{ marginTop: 20 }}>Cor de destaque</h3>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {ACCENT_PRESETS.map((c) => (
                  <button
                    key={c}
                    onClick={() => patch({ accent: c })}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 10,
                      background: c,
                      border: settings.accent === c ? '3px solid var(--text)' : '1px solid var(--border)',
                      cursor: 'pointer',
                    }}
                    title={c}
                  />
                ))}
              </div>

              <h3 style={{ marginTop: 20 }}>Tamanho dos ícones da área de trabalho</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                {[40, 48, 56].map((s) => (
                  <button key={s} className={`nx-btn nx-btn-sm ${settings.iconSize === s ? 'nx-btn-primary' : ''}`} onClick={() => patch({ iconSize: s })}>
                    {s}px
                  </button>
                ))}
              </div>

              <h3 style={{ marginTop: 20 }}>Barra de tarefas</h3>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={settings.taskbarLabels} onChange={(e) => patch({ taskbarLabels: e.target.checked })} />
                Mostrar rótulos dos aplicativos na barra
              </label>
            </div>
          )}

          {section === 'wallpaper' && (
            <div className="nx-settings-section">
              <h3>Papel de parede</h3>
              <div className="nx-wall-grid">
                {WALLPAPERS.map((w) => (
                  <div
                    key={w.id}
                    className={`nx-wall-tile ${settings.wallpaper === w.id ? 'active' : ''}`}
                    style={{ background: w.css }}
                    onClick={() => patch({ wallpaper: w.id })}
                    title={w.name}
                  >
                    <span style={{ position: 'absolute', bottom: 8, left: 10, fontSize: 11, color: '#fff', textShadow: '0 1px 3px #000' }}>
                      {w.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'storage' && (
            <div className="nx-settings-section">
              <h3>Armazenamento</h3>
              <div className="nx-card" style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Database size={18} />
                  <div>
                    <strong>{storage.adapter.label}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      {keyCount === null ? 'contando itens…' : `${keyCount} conjunto(s) de dados neste perfil`}
                    </div>
                  </div>
                </div>
              </div>

              {session?.mode !== 'firebase' && (
                <div className="nx-card" style={{ marginBottom: 14 }}>
                  <strong style={{ fontSize: 13 }}>Como ativar a nuvem gratuita (Firebase Spark)</strong>
                  <ol style={{ fontSize: 12.5, lineHeight: 1.7, paddingLeft: 18, margin: '10px 0 0' }}>
                    <li>Acesse console.firebase.google.com e crie um projeto plano <b>Spark</b> (não ative cobrança).</li>
                    <li>Authentication → Sign-in method → ative <b>E-mail/Password</b>.</li>
                    <li>Firestore Database → criar banco (região próxima) e publique as regras de <code>firebase/firestore.rules</code>.</li>
                    <li>Copie <code>public/firebase-config.example.json</code> para <code>public/firebase-config.json</code> e cole as chaves do projeto.</li>
                    <li>Publique o site (GitHub Pages). O login e a sincronização passam a funcionar sem custo.</li>
                  </ol>
                </div>
              )}

              {session?.mode === 'firebase' && (
                <div className="nx-card" style={{ marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
                  <CheckCircle2 size={18} color="var(--success)" />
                  <span style={{ fontSize: 13 }}>Conectado ao Firestore. Os dados são isolados por UID pelas regras de segurança.</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="nx-btn nx-btn-sm" onClick={exportBackup} disabled={busy}>
                  <Download size={14} /> Exportar backup (JSON)
                </button>
                <button className="nx-btn nx-btn-sm" onClick={() => importRef.current?.click()} disabled={busy}>
                  <Upload size={14} /> Importar backup
                </button>
                <input ref={importRef} type="file" accept="application/json" hidden onChange={onImport} />
                <button className="nx-btn nx-btn-sm nx-btn-danger" onClick={clearAll}>
                  <Trash2 size={14} /> Apagar dados do perfil
                </button>
                <button className="nx-btn nx-btn-sm nx-btn-ghost" onClick={reset}>
                  Restaurar preferências padrão
                </button>
              </div>
            </div>
          )}

          {section === 'about' && (
            <div className="nx-settings-section">
              <h3>Sobre o NEXUS OS</h3>
              <div className="nx-card" style={{ marginBottom: 14 }}>
                <strong>NEXUS OS 1.2.0</strong>
                <p style={{ fontSize: 12.5, color: 'var(--text-dim)', margin: '8px 0 0' }}>
                  Ambiente de desktop virtual que roda inteiramente no navegador. Nenhum servidor é executado no
                  computador do usuário; o build é estático e hospedado em plataforma gratuita.
                </p>
              </div>
              <h3>Stack gratuita</h3>
              <div className="nx-card" style={{ fontSize: 12.5, lineHeight: 1.8 }}>
                <div>· React 19 + TypeScript + Vite (build estático)</div>
                <div>· Lucide Icons (ícones MIT)</div>
                <div>· GitHub Pages — hospedagem estática gratuita</div>
                <div>· Firebase Authentication (Email/Senha, plano Spark)</div>
                <div>· Cloud Firestore (plano Spark gratuito; cotas atuais no console Firebase)</div>
              </div>
              <h3 style={{ marginTop: 16 }}>Limitações conhecidas</h3>
              <div className="nx-card" style={{ fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.7 }}>
                <div>· O navegador interno não renderiza sites que enviam X-Frame-Options; esses abrem em nova aba.</div>
                <div>· Modo local: dados ficam apenas no navegador; sem senha e sem sync entre aparelhos.</div>
                <div>· Cotas gratuitas do Firebase Spark se aplicam; não há cobrança automática.</div>
                <div>· O terminal é sandbox por whitelist; não executa programas do sistema.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
