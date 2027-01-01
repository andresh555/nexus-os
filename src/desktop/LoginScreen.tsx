import { useState } from 'react'
import { ArrowRight, CloudOff, LogIn, UserPlus } from 'lucide-react'
import { useAuth } from '../core/auth/AuthContext'

type Tab = 'signin' | 'signup'

export default function LoginScreen() {
  const { auth } = useAuth()
  const fb = auth.config !== null

  const [tab, setTab] = useState<Tab>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setInfo('')
    const r =
      tab === 'signup'
        ? await auth.signUpEmail(email.trim(), password, name.trim())
        : await auth.signInEmail(email.trim(), password)
    setBusy(false)
    if (!r.ok) setError(r.error ?? 'Falha na autenticação.')
  }

  function submitLocal(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const r = auth.signInLocal(name)
    if (!r.ok) setError(r.error ?? 'Falha ao entrar no modo local.')
  }

  async function resetPassword() {
    setInfo('')
    setError('')
    if (!email.trim()) {
      setError('Informe o e-mail da conta no campo acima.')
      return
    }
    const r = await auth.sendPasswordReset(email.trim())
    setInfo(r.ok ? 'E-mail de redefinição enviado. Verifique a caixa de entrada.' : r.error ?? 'Falha ao enviar.')
  }

  return (
    <div className="nx-login">
      <form className="nx-login-card" onSubmit={fb ? submitEmail : submitLocal}>
        <div className="nx-login-logo">
          <div className="mark">N</div>
          <div>
            <strong style={{ fontSize: 17 }}>NEXUS OS</strong>
            <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Desktop virtual no navegador</div>
          </div>
        </div>

        {fb ? (
          <>
            <div className="nx-login-tabs">
              <button type="button" className={tab === 'signin' ? 'active' : ''} onClick={() => setTab('signin')}>
                <LogIn size={13} style={{ marginRight: 6 }} /> Entrar
              </button>
              <button type="button" className={tab === 'signup' ? 'active' : ''} onClick={() => setTab('signup')}>
                <UserPlus size={13} style={{ marginRight: 6 }} /> Cadastrar
              </button>
            </div>

            {tab === 'signup' && (
              <>
                <label className="nx-label">Nome</label>
                <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" />
              </>
            )}
            <label className="nx-label">E-mail</label>
            <input className="nx-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@exemplo.com" autoComplete="email" />
            <label className="nx-label">Senha</label>
            <input className="nx-input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Pelo menos 6 caracteres" autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} />

            {error && <div className="nx-login-error">{error}</div>}
            {info && <div className="nx-login-note" style={{ color: 'var(--success)' }}>{info}</div>}

            <button className="nx-btn nx-btn-primary" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} disabled={busy}>
              {busy ? 'Aguarde…' : tab === 'signup' ? 'Criar conta' : 'Entrar'} <ArrowRight size={14} />
            </button>
            {tab === 'signin' && (
              <button type="button" className="nx-btn nx-btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={resetPassword}>
                Esqueci minha senha
              </button>
            )}
            <div className="nx-login-note">
              Contas e senhas são gerenciadas pelo Firebase Authentication (plano Spark gratuito). As senhas nunca
              são armazenadas neste código.
            </div>
          </>
        ) : (
          <>
            <div className="nx-card" style={{ marginBottom: 16, display: 'flex', gap: 10, fontSize: 12.5, color: 'var(--text-dim)' }}>
              <CloudOff size={18} style={{ flexShrink: 0, color: 'var(--warning)' }} />
              <span>
                Modo local: sem configuração de nuvem, você entra como visitante e os dados ficam salvos apenas
                neste navegador. Para contas com senha e sincronização, configure o Firebase (gratuita) em
                Configurações → Armazenamento.
              </span>
            </div>
            <label className="nx-label">Como você quer ser chamado?</label>
            <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Visitante" autoFocus />
            {error && <div className="nx-login-error">{error}</div>}
            <button className="nx-btn nx-btn-primary" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }}>
              Entrar como visitante <ArrowRight size={14} />
            </button>
            <div className="nx-login-footer">Nenhum dado é enviado em modo local.</div>
          </>
        )}
      </form>
    </div>
  )
}
