import { describe, expect, it } from 'vitest'
import { StorageService, SAVE_DEBOUNCE_MS } from './service'
import { MemoryAdapter, deferred, makeService, profile, sleep } from './test-adapter'

const note = (id: string, title: string) => ({
  id,
  title,
  body: '',
  tags: [],
  pinned: false,
  color: 'transparent',
  createdAt: 1,
  updatedAt: 1,
})

describe('StorageService — estado compartilhado e gravação confiável', () => {
  it('compartilha a mesma chave entre assinantes: alteração de um é vista pelo outro antes do debounce', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('notes.items')

    let seenByA: unknown
    let seenByB: unknown
    svc.subscribeKey('notes.items', () => (seenByA = svc.getSnapshot('notes.items').value))
    svc.subscribeKey('notes.items', () => (seenByB = svc.getSnapshot('notes.items').value))

    // "Componente A" grava
    svc.stage('notes.items', [note('n1', 'do A')])

    // "Componente B" já enxerga, sem gravação e sem recarregar
    expect(seenByA).toEqual([note('n1', 'do A')])
    expect(seenByB).toEqual([note('n1', 'do A')])
    expect(adapter.setCalls).toBe(0) // ainda dentro do debounce

    // "Componente B" altera em cima do estado atual (updater funcional)
    svc.stage('notes.items', (prev) => [...(prev as ReturnType<typeof note>[]), note('n2', 'do B')])
    expect(svc.getSnapshot<ReturnType<typeof note>[]>('notes.items').value?.map((n) => n.id)).toEqual(['n1', 'n2'])
  })

  it('agrupa várias alterações do debounce em uma única gravação com o valor final', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')

    svc.stage('terminal.history', ['a'])
    svc.stage('terminal.history', ['b', 'a'])
    svc.stage('terminal.history', ['c', 'b', 'a'])
    expect(adapter.setCalls).toBe(0)

    await sleep(SAVE_DEBOUNCE_MS + 80)
    expect(adapter.setCalls).toBe(1)
    expect(adapter.store.get('terminal.history')).toEqual(['c', 'b', 'a'])
  })

  it('gravações concorrentes são serializadas: a antiga lenta não sobrescreve a mais nova', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('notes.items')

    const gate = deferred()
    adapter.hold = gate.promise

    svc.stage('notes.items', [note('n1', 'versão 1')])
    const flushing = svc.flush('notes.items') // inicia a 1ª gravação (presa no gate)
    await sleep(0)
    expect(adapter.setCalls).toBe(1)

    // Enquanto a 1ª gravação está em andamento, chega a versão 2.
    svc.stage('notes.items', [note('n1', 'versão 2')])
    svc.stage('notes.items', [note('n1', 'versão 3')])
    // O que a interface mostra é sempre a versão mais recente.
    expect(svc.getSnapshot<ReturnType<typeof note>[]>('notes.items').value?.[0].title).toBe('versão 3')

    gate.resolve()
    await flushing

    expect(adapter.writes.map((w) => (w.value as ReturnType<typeof note>[])[0].title)).toEqual(['versão 1', 'versão 3'])
    expect((adapter.store.get('notes.items') as ReturnType<typeof note>[])[0].title).toBe('versão 3')
    expect(svc.getSnapshot('notes.items').saving).toBe(false)
  })

  it('fechar o serviço (logout/refresh) grava o que ainda estava no debounce', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('settings')
    svc.stage('settings', { theme: 'ocean' })
    expect(adapter.store.has('settings')).toBe(false)

    await svc.close() // não houve flush manual

    expect(adapter.store.get('settings')).toMatchObject({ theme: 'ocean' })
    // depois de fechado, novas alterações são recusadas (não somem em silêncio)
    expect(svc.stage('settings', { theme: 'light' })).toBe(false)
  })

  it('pagehide (fechar aba/navegar) dispara a gravação pendente', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')
    svc.stage('terminal.history', ['help'])
    window.dispatchEvent(new Event('pagehide'))
    await sleep(10)
    expect(adapter.store.get('terminal.history')).toEqual(['help'])
    await svc.close()
  })

  it('recarregar (novo serviço sobre o mesmo armazenamento) lê exatamente o que foi gravado', async () => {
    const adapter = new MemoryAdapter()
    const s1 = await makeService(adapter)
    await s1.ensureLoaded('settings')
    s1.stage('settings', { theme: 'sunset', accent: '#22d3ee' })
    await s1.close()

    const s2 = await makeService(adapter)
    await s2.ensureLoaded('settings')
    const snap = s2.getSnapshot<{ theme: string; accent: string; iconSize: number }>('settings')
    expect(snap.ready).toBe(true)
    expect(snap.value).toMatchObject({ theme: 'sunset', accent: '#22d3ee', iconSize: 48 })
  })
})

describe('StorageService — falhas visíveis e recuperáveis', () => {
  it('falha de gravação (cota cheia) fica visível, preserva o valor em memória e permite tentar de novo', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('notes.items')

    const quota = new Error('cheio')
    quota.name = 'QuotaExceededError'
    adapter.failNextSet = quota

    svc.stage('notes.items', [note('n1', 'não pode sumir')])
    await svc.flush()

    const health = svc.getHealth()
    expect(health.phase).toBe('error')
    expect(health.issues).toHaveLength(1)
    expect(health.issues[0]).toMatchObject({ key: 'notes.items', phase: 'save' })
    expect(health.issues[0].error.code).toBe('quota')

    const snap = svc.getSnapshot<ReturnType<typeof note>[]>('notes.items')
    expect(snap.value?.[0].title).toBe('não pode sumir') // nada foi perdido
    expect(snap.saving).toBe(true)
    expect(snap.error?.code).toBe('quota')
    expect(adapter.store.has('notes.items')).toBe(false)

    await svc.retry('notes.items')

    expect(adapter.store.get('notes.items')).toEqual([note('n1', 'não pode sumir')])
    expect(svc.getHealth().issues).toHaveLength(0)
    expect(svc.getSnapshot('notes.items').saving).toBe(false)
  })

  it('whenSaved confirmar a gravação e rejeitar em caso de falha (confirmação real)', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')

    svc.stage('terminal.history', ['ls'])
    await expect(svc.whenSaved('terminal.history')).resolves.toBeUndefined()
    expect(adapter.store.get('terminal.history')).toEqual(['ls'])

    adapter.failNextSet = new Error('disco cheio')
    svc.stage('terminal.history', ['ls', 'pwd'])
    await expect(svc.whenSaved('terminal.history')).rejects.toBeTruthy()
    expect(svc.getHealth().issues[0].phase).toBe('save')
  })

  it('falha de leitura NÃO vira "vazio": bloqueia escritas até carregar de verdade', async () => {
    const adapter = new MemoryAdapter()
    adapter.store.set('settings', { theme: 'ocean' })
    adapter.failNextGet = new Error('rede fora')
    const svc = await makeService(adapter)

    await svc.ensureLoaded('settings')
    const snap = svc.getSnapshot('settings')
    expect(snap.ready).toBe(false)
    expect(snap.error).toBeTruthy()
    expect(svc.getHealth().issues[0]).toMatchObject({ key: 'settings', phase: 'load' })

    // Gravar agora substituiria o valor real que ainda não chegou.
    expect(svc.stage('settings', { theme: 'light' })).toBe(false)
    expect((adapter.store.get('settings') as { theme: string }).theme).toBe('ocean')

    await svc.retry('settings')
    expect(svc.getSnapshot<{ theme: string }>('settings').value?.theme).toBe('ocean')
    expect(svc.stage('settings', { theme: 'light' })).toBe(true)
  })

  it('dados corrompidos são preservados, bloqueiam sobrescrita e podem ser redefinidos explicitamente', async () => {
    const adapter = new MemoryAdapter()
    adapter.store.set('notes.items', { isto: 'não é uma lista' })
    const svc = await makeService(adapter)

    await svc.ensureLoaded('notes.items')
    expect(svc.getSnapshot('notes.items').error?.code).toBe('corrupt')
    expect(svc.stage('notes.items', [note('n1', 'x')])).toBe(false)
    expect(adapter.store.get('notes.items')).toEqual({ isto: 'não é uma lista' })

    await svc.resetKey('notes.items')
    expect(adapter.store.has('notes.items')).toBe(false)
    expect(svc.getSnapshot('notes.items').ready).toBe(true)
    expect(svc.stage('notes.items', [note('n1', 'novo')])).toBe(true)
    await svc.flush()
    expect(adapter.store.get('notes.items')).toEqual([note('n1', 'novo')])
  })

  it('alteração vinda de outra aba é aplicada quando não há nada pendente aqui', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('notes.items')
    await svc.ensureLoaded('terminal.history')

    adapter.emitExternal('terminal.history', ['cd /', 'ls'])
    expect(svc.getSnapshot('terminal.history').value).toEqual(['cd /', 'ls'])

    // Com alteração local pendente, a versão local prevalece (não é revertida no meio da digitação).
    svc.stage('terminal.history', ['local'])
    adapter.emitExternal('terminal.history', ['remoto'])
    expect(svc.getSnapshot('terminal.history').value).toEqual(['local'])
    await svc.flush()
    expect(adapter.store.get('terminal.history')).toEqual(['local'])
  })
})

describe('StorageService — isolamento entre usuários (localStorage real)', () => {
  it('dois perfis no mesmo navegador não compartilham nem vazam dados', async () => {
    localStorage.clear()
    const a = new StorageService(profile('uid-alice', 'Alice'), null)
    const b = new StorageService(profile('uid-bob', 'Bob'), null)
    await a.init()
    await b.init()

    await a.ensureLoaded('notes.items')
    await b.ensureLoaded('notes.items')
    a.stage('notes.items', [note('a1', 'segredo da Alice')])
    await a.flush()
    await a.close()

    // Bob nunca vê os dados da Alice, mesmo com a mesma chave lógica.
    const bFresh = new StorageService(profile('uid-bob', 'Bob'), null)
    await bFresh.init()
    await bFresh.ensureLoaded('notes.items')
    expect(bFresh.getSnapshot('notes.items').hasValue).toBe(false)
    bFresh.stage('notes.items', [note('b1', 'nota do Bob')])
    await bFresh.flush()

    // E Bob gravando não altera os dados da Alice.
    const aReload = new StorageService(profile('uid-alice', 'Alice'), null)
    await aReload.init()
    await aReload.ensureLoaded('notes.items')
    expect((aReload.getSnapshot<ReturnType<typeof note>[]>('notes.items').value ?? []).map((n) => n.title)).toEqual([
      'segredo da Alice',
    ])
    await bFresh.close()
    await aReload.close()
  })

  it('chaves ficam sob o namespace nexus.v1:<uid>:', async () => {
    localStorage.clear()
    const a = new StorageService(profile('uid-x'), null)
    await a.init()
    await a.ensureLoaded('terminal.history')
    a.stage('terminal.history', ['whoami'])
    await a.flush()
    expect(localStorage.getItem('nexus.v1:uid-x:terminal.history')).toBe('["whoami"]')
    expect(localStorage.getItem('nexus.v1:uid-y:terminal.history')).toBeNull()
    await a.close()
  })
})
