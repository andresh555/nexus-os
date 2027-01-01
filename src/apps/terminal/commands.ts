import type { AppId, SettingsData, ThemeId } from '../../types'
import { REGISTRY } from '../registry'
import { THEMES, WALLPAPERS } from '../../core/theme/wallpapers'
import {
  children,
  makeId,
  removeNode,
  ROOT_ID,
  validateName,
  type FsNode,
} from '../files/fs.service'

/**
 * Terminal sandbox do NEXUS OS.
 * Apenas comandos em whitelist são executados; não há eval, spawn, fetch ou
 * acesso ao sistema do usuário. Tudo opera na árvore de arquivos virtual.
 */

export interface TermCtx {
  userName: string
  nodes: FsNode[]
  setNodes: (n: FsNode[]) => void
  cwd: string
  setCwd: (id: string) => void
  openApp: (id: AppId) => void
  patchSettings: (p: Partial<SettingsData>) => void
  history: string[]
  cloudMode: boolean
}

export interface TermResult {
  out: string[]
  err: string[]
  clear?: boolean
}

type Handler = (args: string[], ctx: TermCtx) => TermResult

function nodeByPath(nodes: FsNode[], cwd: string, path: string): FsNode | null {
  const clean = path.replace(/^~\/?/, '/')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length === 0) return nodes.find((n) => n.id === cwd) ?? null
  let curId = clean.startsWith('/') ? ROOT_ID : cwd
  for (const part of parts) {
    if (part === '.') continue
    if (part === '..') {
      const cur = nodes.find((n) => n.id === curId)
      curId = cur?.parentId ?? ROOT_ID
      continue
    }
    const next = nodes.find((n) => n.parentId === curId && n.name === part)
    if (!next) return null
    curId = next.id
  }
  return nodes.find((n) => n.id === curId) ?? null
}

export function displayPath(nodes: FsNode[], id: string): string {
  const parts: string[] = []
  let cur = nodes.find((n) => n.id === id)
  let guard = 0
  while (cur && guard++ < 40) {
    if (cur.parentId === null) break
    parts.unshift(cur.name)
    cur = cur.parentId ? nodes.find((n) => n.id === cur!.parentId) : undefined
  }
  return parts.length ? '/' + parts.join('/') : '/'
}

const COMMANDS: Record<string, Handler> = {
  help: () => ({
    out: [
      'Comandos disponíveis (terminal sandbox):',
      '  help                 esta ajuda',
      '  apps                 listar aplicativos instaláveis',
      '  open <app>           abrir um aplicativo (ex.: open files)',
      '  ls [-l]              listar pasta atual',
      '  cd <pasta>           navegar (cd .., cd /)',
      '  pwd                  caminho atual',
      '  mkdir <nome>         criar pasta',
      '  touch <nome>         criar arquivo de texto vazio',
      '  cat <arquivo>        exibir conteúdo de arquivo de texto',
      '  rm <nome>            remover item (pasta ou arquivo)',
      '  echo <texto>         exibir texto',
      '  date                 data e hora do sistema',
      '  whoami               usuário atual',
      '  theme [nome]         ver trocar tema (aurora, midnight, ocean, sunset, light, mono)',
      '  wall [id]            ver ou trocar papel de parede',
      '  history              histórico de comandos',
      '  settings             abrir as configurações',
      '  credits              serviços gratuitos utilizados',
      '  clear                limpar a tela',
      '  neofetch             resumo do sistema',
    ],
    err: [],
  }),

  apps: () => ({
    out: REGISTRY.map((a) => `  ${a.id.padEnd(11)} ${a.name} — ${a.desc}`),
    err: [],
  }),

  open: (args, ctx) => {
    const id = args[0] as AppId | undefined
    const meta = REGISTRY.find((a) => a.id === id)
    if (!meta) return { out: [], err: [`open: app não encontrado. Use "apps" para listar.`] }
    ctx.openApp(meta.id)
    return { out: [`Abrindo ${meta.name}…`], err: [] }
  },

  ls: (args, ctx) => {
    const long = args.includes('-l')
    const items = children(ctx.nodes, ctx.cwd)
    if (items.length === 0) return { out: ['(vazio)'], err: [] }
    return {
      out: items.map((n) => {
        if (n.type === 'folder') return long ? `drwx  ${n.name}/` : `${n.name}/`
        const size = n.content ? new Blob([n.content]).size : 0
        return long ? `-rw-  ${String(size).padStart(6)}B  ${n.name}` : n.name
      }),
      err: [],
    }
  },

  cd: (args, ctx) => {
    const target = args[0] ?? '/'
    if (target === '/' || target === '~') {
      ctx.setCwd(ROOT_ID)
      return { out: [], err: [] }
    }
    const node = nodeByPath(ctx.nodes, ctx.cwd, target)
    if (!node) return { out: [], err: [`cd: no such file or directory: ${target}`] }
    if (node.type !== 'folder') return { out: [], err: [`cd: não é um diretório: ${target}`] }
    ctx.setCwd(node.id)
    return { out: [], err: [] }
  },

  pwd: (_args, ctx) => ({ out: [displayPath(ctx.nodes, ctx.cwd)], err: [] }),

  mkdir: (args, ctx) => {
    const name = args.join(' ')
    const errName = validateName(name)
    if (errName) return { out: [], err: [`mkdir: ${errName}`] }
    if (ctx.nodes.some((n) => n.parentId === ctx.cwd && n.name.toLowerCase() === name.toLowerCase()))
      return { out: [], err: [`mkdir: já existe "${name}"`] }
    const node: FsNode = {
      id: makeId(),
      parentId: ctx.cwd,
      name,
      type: 'folder',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    ctx.setNodes([...ctx.nodes, node])
    return { out: [`pasta criada: ${name}/`], err: [] }
  },

  touch: (args, ctx) => {
    const name = args.join(' ')
    const errName = validateName(name)
    if (errName) return { out: [], err: [`touch: ${errName}`] }
    if (ctx.nodes.some((n) => n.parentId === ctx.cwd && n.name.toLowerCase() === name.toLowerCase()))
      return { out: [], err: [`touch: "${name}" já existe`] }
    const node: FsNode = {
      id: makeId(),
      parentId: ctx.cwd,
      name,
      type: 'file',
      mime: 'text/plain',
      content: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    ctx.setNodes([...ctx.nodes, node])
    return { out: [], err: [] }
  },

  cat: (args, ctx) => {
    const node = nodeByPath(ctx.nodes, ctx.cwd, args[0] ?? '')
    if (!node) return { out: [], err: [`cat: arquivo não encontrado: ${args[0] ?? ''}`] }
    if (node.type === 'folder') return { out: [], err: [`cat: é uma pasta: ${node.name}`] }
    if (node.content?.startsWith('data:')) return { out: ['(arquivo binário/imagem — use o NEXUS Files para visualizar)'], err: [] }
    return { out: (node.content ?? '').split('\n'), err: [] }
  },

  rm: (args, ctx) => {
    const node = nodeByPath(ctx.nodes, ctx.cwd, args[0] ?? '')
    if (!node) return { out: [], err: [`rm: não encontrado: ${args[0] ?? ''}`] }
    if (node.id === ROOT_ID) return { out: [], err: ['rm: impossível remover a raiz do sistema.'] }
    ctx.setNodes(removeNode(ctx.nodes, node.id))
    return { out: [`removido: ${node.name}`], err: [] }
  },

  echo: (args) => ({ out: [args.join(' ')], err: [] }),

  date: () => ({ out: [new Date().toLocaleString('pt-BR')], err: [] }),

  whoami: (_args, ctx) => ({
    out: [`${ctx.userName} (${ctx.cloudMode ? 'conta Firebase — nuvem' : 'modo local — navegador'})`],
    err: [],
  }),

  theme: (args, ctx) => {
    if (args.length === 0)
      return { out: ['disponíveis: ' + THEMES.map((t) => t.id).join(', '), 'use theme <nome> para trocar'], err: [] }
    const id = args[0] as ThemeId
    if (!THEMES.some((t) => t.id === id)) return { out: [], err: [`theme: tema desconhecido "${args[0]}"`] }
    ctx.patchSettings({ theme: id })
    return { out: [`tema aplicado: ${id}`], err: [] }
  },

  wall: (args, ctx) => {
    if (args.length === 0)
      return { out: ['papéis de parede: ' + WALLPAPERS.map((w) => `${w.id}`).join(', '), 'uso: wall <id>'], err: [] }
    const w = WALLPAPERS.find((x) => x.id === args[0])
    if (!w) return { out: [], err: [`wall: id desconhecido "${args[0]}"`] }
    ctx.patchSettings({ wallpaper: w.id })
    return { out: [`papel de parede: ${w.name}`], err: [] }
  },

  history: (_args, ctx) => ({
    out: ctx.history.map((h, i) => `  ${String(i + 1).padStart(3)}  ${h}`),
    err: [],
  }),

  settings: (_args, ctx) => {
    ctx.openApp('settings')
    return { out: ['Abrindo NEXUS Settings…'], err: [] }
  },

  credits: () => ({
    out: [
      'Serviços gratuitos utilizados no NEXUS OS:',
      '  · GitHub Pages        — hospedagem estática (sem custo)',
      '  · Firebase Spark      — Auth + Firestore (cota gratuita)',
      '  · Vite / React        — build no CI (sem servidor próprio)',
      'Nenhum serviço pago, nenhum cartão de crédito.',
    ],
    err: [],
  }),

  clear: () => ({ out: [], err: [], clear: true }),

  neofetch: (_args, ctx) => ({
    out: [
      '        ▟▙▟▙        NEXUS OS 1.2.0 (web)',
      '       ▟▛▜▛▜       Usuário: ' + ctx.userName,
      '      ▟▙ ▟▙        Sessão: ' + (ctx.cloudMode ? 'Firebase Auth (nuvem)' : 'Local (navegador)'),
      '       ▜▛▛▜        Shell: nexsh 1.0 (sandbox whitelist)',
      '        ▝▘         Apps: ' + REGISTRY.length + ' instalados',
      '                 Armazenamento: ' + (ctx.cloudMode ? 'Cloud Firestore' : 'localStorage'),
      '                 Stack: React + TypeScript + Vite + Lucide',
    ],
    err: [],
  }),
}

export function runCommand(raw: string, ctx: TermCtx): TermResult {
  const line = raw.trim()
  if (!line) return { out: [], err: [] }
  if (/[;&|`$<>\\]/.test(line))
    return {
      out: [],
      err: ['Rejeitado: operadores de shell (; & | ` $ < > \\) não são permitidos neste terminal sandbox.'],
    }
  const [cmd, ...args] = line.split(/\s+/)
  const handler = COMMANDS[cmd.toLowerCase()]
  if (!handler) return { out: [], err: [`nx: comando não encontrado: ${cmd} — digite "help".`] }
  return handler(args, ctx)
}

export const COMMAND_NAMES = Object.keys(COMMANDS)
