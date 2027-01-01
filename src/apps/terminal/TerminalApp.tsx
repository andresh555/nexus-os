import { useEffect, useRef, useState } from 'react'
import type { AppProps } from '../../types'
import { usePersistedState } from '../../core/usePersistedState'
import { useWm } from '../../core/wm/WmContext'
import { useSettings } from '../../core/settings/SettingsContext'
import { useAuth } from '../../core/auth/AuthContext'
import { StorageGate } from '../../core/StorageGate'
import { initialFs, type FsNode } from '../files/fs.service'
import { displayPath, runCommand } from './commands'

interface Line {
  id: number
  kind: 'cmd' | 'out' | 'err'
  text: string
}

let lid = 1

const BANNER = [
  'NEXUS OS Terminal — nexsh 1.0 (sandbox seguro)',
  'Digite help para listar os comandos. Nenhum comando executa código no seu computador.',
  '',
]

export default function TerminalApp(_props: AppProps) {
  const [nodes, setNodes, nodesReady] = usePersistedState<FsNode[]>('fs.nodes', initialFs)
  const [cwd, setCwd, cwdReady] = usePersistedState<string>('fs.cwd', () => 'root')
  const [history, setHistory, historyReady] = usePersistedState<string[]>('terminal.history', () => [])
  const [lines, setLines] = useState<Line[]>(() =>
    BANNER.map((t) => ({ id: lid++, kind: 'out' as const, text: t })),
  )
  const [input, setInput] = useState('')
  const [idx, setIdx] = useState(-1)
  const bodyRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { openApp } = useWm()
  const { patch } = useSettings()
  const { session } = useAuth()

  const ready = nodesReady && cwdReady && historyReady
  const cwdValid = nodes.some((n) => n.id === cwd) ? cwd : 'root'
  const prompt = `${session?.profile.name ?? 'visitante'}@nexus:${displayPath(nodes, cwdValid)}$`

  // Mantém o diretório do terminal coerente quando a pasta atual é removida.
  useEffect(() => {
    if (ready && cwd !== cwdValid) setCwd(cwdValid)
  }, [ready, cwd, cwdValid, setCwd])

  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines])

  function submit() {
    const raw = input
    if (!ready) return // dados ainda carregando: não executa sobre uma árvore provisória
    if (!raw.trim()) {
      setInput('')
      setIdx(-1)
      return
    }
    const ctx = {
      userName: session?.profile.name ?? 'visitante',
      nodes,
      setNodes,
      cwd: cwdValid,
      setCwd,
      openApp,
      patchSettings: patch,
      history,
      cloudMode: session?.mode === 'firebase',
    }
    const res = runCommand(raw, ctx)
    if (res.clear) {
      setLines([])
    } else {
      const add: Line[] = [{ id: lid++, kind: 'cmd', text: `${prompt} ${raw}` }]
      for (const t of res.out) add.push({ id: lid++, kind: 'out', text: t })
      for (const t of res.err) add.push({ id: lid++, kind: 'err', text: t })
      setLines((ls) => [...ls, ...add])
    }
    setHistory((prev) => [raw, ...prev].slice(0, 80))
    setInput('')
    setIdx(-1)
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      submit()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (history.length === 0) return
      const ni = idx < 0 ? history.length - 1 : Math.max(0, idx - 1)
      setIdx(ni)
      setInput(history[ni])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (idx < 0) return
      const ni = idx + 1
      if (ni >= history.length) {
        setIdx(-1)
        setInput('')
      } else {
        setIdx(ni)
        setInput(history[ni])
      }
    }
  }

  if (!ready) return <StorageGate keys={['fs.nodes', 'fs.cwd', 'terminal.history']} />

  return (
    <div className="nx-term" onClick={() => inputRef.current?.focus()}>
      <div className="nx-term-out" ref={bodyRef}>
        {lines.map((l) => (
          <div key={l.id} className={l.kind === 'err' ? 'err' : l.kind === 'cmd' ? 'dim' : ''}>
            {l.text}
          </div>
        ))}
      </div>
      <div className="nx-term-line">
        <span className="ps1">{prompt}</span>
        <input
          ref={inputRef}
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          spellCheck={false}
          aria-label="Entrada do terminal"
        />
      </div>
    </div>
  )
}
