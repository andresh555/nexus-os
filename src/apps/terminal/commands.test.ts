import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runCommand, type TermCtx } from './commands'
import { initialFs, ROOT_ID, type FsNode } from '../files/fs.service'

function makeCtx() {
  const state = { nodes: initialFs(), cwd: ROOT_ID }
  const ctx: TermCtx & { state: typeof state } = {
    state,
    userName: 'tester',
    get nodes() {
      return state.nodes
    },
    setNodes: (n: FsNode[]) => {
      state.nodes = n
    },
    get cwd() {
      return state.cwd
    },
    setCwd: (id: string) => {
      state.cwd = id
    },
    openApp: vi.fn(),
    patchSettings: vi.fn(),
    history: ['help'],
    cloudMode: false,
  }
  return ctx
}

describe('Terminal sandbox — comandos em whitelist', () => {
  let ctx: ReturnType<typeof makeCtx>
  beforeEach(() => {
    ctx = makeCtx()
    vi.clearAllMocks()
  })

  it('help lista comandos seguros', () => {
    const r = runCommand('help', ctx)
    expect(r.err).toHaveLength(0)
    expect(r.out.join('\n')).toContain('mkdir')
  })

  it('comando desconhecido retorna erro e nunca executa nada', () => {
    const r = runCommand('rm -rf /etc/passwd', ctx)
    expect(r.err.length).toBeGreaterThan(0)
  })

  it('rejeita operadores de shell (; & | ` $ < > \\)', () => {
    const r = runCommand('echo a; cat /etc/passwd', ctx)
    expect(r.err[0]).toMatch(/sandbox|shell/i)
  })

  it('mkdir cria pasta e ls a lista', () => {
    runCommand('mkdir Projetos', ctx)
    expect(ctx.state.nodes.some((n) => n.parentId === ROOT_ID && n.name === 'Projetos')).toBe(true)
    const ls = runCommand('ls', ctx)
    expect(ls.out.join('\n')).toContain('Projetos/')
  })

  it('cd navega por nome, pwd mostra caminho e cd .. retorna', () => {
    runCommand('mkdir Projetos', ctx)
    let r = runCommand('cd Projetos', ctx)
    expect(r.err).toHaveLength(0)
    expect(runCommand('pwd', ctx).out[0]).toBe('/Projetos')
    r = runCommand('cd ..', ctx)
    expect(r.err).toHaveLength(0)
    expect(ctx.state.cwd).toBe(ROOT_ID)
  })

  it('touch cria arquivo de texto e cat o lê', () => {
    runCommand('touch nota.txt', ctx)
    const f = ctx.state.nodes.find((n) => n.name === 'nota.txt')!
    expect(f.type).toBe('file')
    const r = runCommand('cat nota.txt', ctx)
    expect(r.err).toHaveLength(0)
  })

  it('rm nunca remove a raiz do sistema', () => {
    const before = ctx.state.nodes.length
    const r = runCommand('rm /', ctx)
    expect(r.err.length).toBeGreaterThan(0)
    expect(ctx.state.nodes.length).toBe(before)
  })

  it('open chama abertura do app pelo registry', () => {
    const r = runCommand('open files', ctx)
    expect(r.err).toHaveLength(0)
    expect(ctx.openApp).toHaveBeenCalledWith('files')
  })

  it('theme aceita tema válido e rejeita inválido', () => {
    expect(runCommand('theme light', ctx).err).toHaveLength(0)
    expect(ctx.patchSettings).toHaveBeenCalledWith({ theme: 'light' })
    expect(runCommand('theme naoexiste', ctx).err.length).toBeGreaterThan(0)
  })

  it('credits cita serviços gratuitos', () => {
    expect(runCommand('credits', ctx).out.join('\n')).toContain('GitHub Pages')
  })

  it('rejeita backtick, expansão $() e redirecionamentos > < | &', () => {
    for (const bad of ['echo `whoami`', 'echo $(whoami)', 'ls > /tmp/x', 'cat a | cat', 'cd /etc; ls', 'rm a & b']) {
      const r = runCommand(bad, ctx)
      expect(r.err.length).toBeGreaterThan(0)
    }
    expect(ctx.state.nodes.length).toBeGreaterThan(0)
  })

  it('cd em arquivo não entra no diretório e não muda o cwd', () => {
    runCommand('touch nota.txt', ctx)
    const before = ctx.state.cwd
    const r = runCommand('cd nota.txt', ctx)
    expect(r.err.length).toBeGreaterThan(0)
    expect(ctx.state.cwd).toBe(before)
  })

  it('mkdir rejeita nome duplicado e cat/rm informam ausência do item', () => {
    expect(runCommand('mkdir Projetos', ctx).err).toHaveLength(0)
    expect(runCommand('mkdir Projetos', ctx).err.length).toBeGreaterThan(0)
    expect(runCommand('cat ausente.txt', ctx).err.length).toBeGreaterThan(0)
    expect(runCommand('rm ausente.txt', ctx).err.length).toBeGreaterThan(0)
  })

  it('open com app inexistente não abre nada', () => {
    const r = runCommand('open naoexiste', ctx)
    expect(r.err.length).toBeGreaterThan(0)
    expect(ctx.openApp).not.toHaveBeenCalled()
  })

  it('rm remove a pasta e todos os descendentes virtuais', () => {
    runCommand('mkdir Pai', ctx)
    const pai = ctx.state.nodes.find((n) => n.name === 'Pai')!
    runCommand(`cd ${pai.name}`, ctx)
    runCommand('mkdir Filho', ctx)
    runCommand('cd ..', ctx)
    runCommand('rm Pai', ctx)
    expect(ctx.state.nodes.some((n) => n.parentId === pai.id)).toBe(false)
  })
})
