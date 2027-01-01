import { useState } from 'react'
import { ExternalLink, Globe, Home, Lock, Search, ShieldAlert } from 'lucide-react'

const LINKS = [
  { name: 'Example.com', url: 'https://example.com', frame: true, note: 'Página de teste que permite embutir' },
  { name: 'MDN Web Docs', url: 'https://developer.mozilla.org/', frame: false, note: 'Abre em nova aba' },
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com/', frame: false, note: 'Busca privada; abre em nova aba' },
  { name: 'Wikipedia', url: 'https://www.wikipedia.org/', frame: false, note: 'Bloqueia frame; abre em nova aba' },
  { name: 'GitHub', url: 'https://github.com/', frame: false, note: 'Bloqueia frame; abre em nova aba' },
]

/**
 * Navegador interno. O iframe usa sandbox (sem scripts) e muitos sites enviam
 * X-Frame-Options e recusam embutimento; nesses casos abrimos em nova aba do
 * navegador do usuário. A limitação é técnica do browser, não do NEXUS OS.
 */
export default function BrowserApp() {
  const [addr, setAddr] = useState('')
  const [view, setView] = useState<string | null>(null)

  function go() {
    const raw = addr.trim()
    if (!raw) return
    if (/\s/.test(raw) || (!raw.includes('.') && !raw.startsWith('http'))) {
      window.open(`https://duckduckgo.com/?q=${encodeURIComponent(raw)}`, '_blank', 'noopener')
      return
    }
    const full = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    setView(full)
  }

  function openExternal() {
    if (view) window.open(view, '_blank', 'noopener')
  }

  return (
    <div className="nx-app">
      <div className="nx-browser-bar">
        <button className="nx-iconbtn" title="Início" onClick={() => setView(null)}>
          <Home size={16} />
        </button>
        <Lock size={13} style={{ opacity: 0.5 }} />
        <input
          className="nx-input"
          placeholder="Digite um endereço ou termo de busca…"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
        />
        <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={go}>
          <Search size={13} /> Ir
        </button>
        <button className="nx-btn nx-btn-sm" onClick={openExternal} disabled={!view}>
          <ExternalLink size={13} /> Abrir fora
        </button>
      </div>
      <div className="nx-browser-view">
        {!view ? (
          <div className="nx-browser-home">
            <h2 style={{ marginTop: 0, display: 'flex', gap: 10, alignItems: 'center' }}>
              <Globe size={22} /> NEXUS Browser
            </h2>
            <p style={{ color: 'var(--text-dim)', fontSize: 13.5, maxWidth: 560 }}>
              Use a barra superior para buscar (o resultado abre em uma aba segura) ou visite um endereço
              direto. Os atalhos abaixo facilitam os sites mais usados.
            </p>
            <div className="nx-grid-cards" style={{ marginTop: 18 }}>
              {LINKS.map((l) => (
                <div key={l.url} className="nx-card">
                  <strong>{l.name}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-faint)', margin: '4px 0 10px' }}>{l.note}</div>
                  <button
                    className="nx-btn nx-btn-sm"
                    onClick={() => (l.frame ? setView(l.url) : window.open(l.url, '_blank', 'noopener'))}
                  >
                    {l.frame ? 'Carregar no quadro' : <><ExternalLink size={13} /> Abrir em nova aba</>}
                  </button>
                </div>
              ))}
            </div>
            <div className="nx-card" style={{ marginTop: 18, display: 'flex', gap: 10, fontSize: 12.5, color: 'var(--text-dim)' }}>
              <ShieldAlert size={18} style={{ flexShrink: 0 }} />
              <span>
                Observação de segurança: o quadro interno é sandboxado e não executa scripts de sites externos.
                Páginas como Google, YouTube, Wikipedia e GitHub bloqueiam embutimento (X-Frame-Options); por
                isso são abertas fora do quadro, no navegador do sistema.
              </span>
            </div>
          </div>
        ) : (
          <>
            <iframe title="NEXUS Browser" sandbox="" referrerPolicy="no-referrer" src={view} />
            <div
              style={{
                position: 'absolute',
                bottom: 10,
                left: 10,
                right: 10,
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '8px 12px',
                fontSize: 12,
                color: 'var(--text-dim)',
                display: 'flex',
                gap: 10,
                alignItems: 'center',
              }}
            >
              <ShieldAlert size={14} />
              Se a página em branco não carregar, o site recusa embutimento: use “Abrir fora”.
              <span style={{ flex: 1 }} />
              <code style={{ fontSize: 11 }}>{view}</code>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
