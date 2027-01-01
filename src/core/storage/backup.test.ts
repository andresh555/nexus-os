import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  StorageService,
  parseBackupInput,
  type RestoreReport,
} from './service'
import { MemoryAdapter, makeService, profile } from './test-adapter'
import { KNOWN_KEYS } from './schema'

const fsTree = [
  { id: 'root', parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
  { id: 'd1', parentId: 'root', name: 'Docs', type: 'folder', createdAt: 1, updatedAt: 10 },
  { id: 'f1', parentId: 'd1', name: 'a.txt', type: 'file', mime: 'text/plain', content: 'olá', createdAt: 1, updatedAt: 10 },
]

const note = (id: string, title: string) => ({
  id,
  title,
  body: 'corpo',
  tags: ['t'],
  pinned: false,
  color: 'transparent',
  createdAt: 1,
  updatedAt: 2,
})

const event = (id: string, dateKey: string, time = '09:00') => ({
  id,
  title: 'Reunião',
  dateKey,
  time,
  color: '#6366f1',
  description: '',
  createdAt: 1,
})

const fullData = {
  settings: { theme: 'ocean', wallpaper: 'ocean-depth', accent: '#22d3ee', iconSize: 56, taskbarLabels: false, userName: 'Ana' },
  'fs.nodes': fsTree,
  'fs.cwd': 'd1',
  'notes.items': [note('n1', 'Backup')],
  'calendar.events': [event('e1', '2027-01-15')],
  'terminal.history': ['ls', 'pwd'],
  'store.installed': { files: true, notes: false },
}

async function filledService() {
  const adapter = new MemoryAdapter()
  const svc = await makeService(adapter, 'ana')
  for (const [k, v] of Object.entries(fullData)) await svc.set(k, v)
  return { adapter, svc }
}

function expectNoLeftovers(target: MemoryAdapter, allowed: string[]) {
  for (const key of target.store.keys()) expect(allowed).toContain(key)
}

describe('Backup — exportação', () => {
  it('gera envelope versionado com todos os conjuntos válidos', async () => {
    const { svc } = await filledService()
    const backup = await svc.createBackup()
    expect(backup.format).toBe(BACKUP_FORMAT)
    expect(backup.version).toBe(BACKUP_VERSION)
    expect(backup.app).toBe('NEXUS OS')
    expect(backup.profile).toEqual({ name: 'ana', provider: 'local' })
    expect(Object.keys(backup.data).sort()).toEqual([...KNOWN_KEYS].sort())
    expect(backup.warnings).toEqual([])
    expect(backup.data['notes.items']).toEqual([note('n1', 'Backup')])
    await svc.close()
  })

  it('grava pendências do debounce antes de exportar (backup não perde a última edição)', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')
    svc.stage('terminal.history', ['último comando']) // ainda no debounce
    const backup = await svc.createBackup()
    expect(backup.data['terminal.history']).toEqual(['último comando'])
    await svc.close()
  })

  it('dados corrompidos ficam fora do backup com aviso, sem quebrar a exportação', async () => {
    const adapter = new MemoryAdapter()
    adapter.store.set('notes.items', '{quebrado}')
    adapter.store.set('terminal.history', ['ok'])
    const svc = await makeService(adapter)
    const backup = await svc.createBackup()
    expect(backup.data).not.toHaveProperty('notes.items')
    expect(backup.data['terminal.history']).toEqual(['ok'])
    expect(backup.warnings.join(' ')).toMatch(/notes\.items/)
    await svc.close()
  })
})

describe('Backup — restauração', () => {
  it('round-trip: restaura todos os conjuntos em um perfil novo', async () => {
    const { svc } = await filledService()
    const backup = await svc.createBackup()
    await svc.close()

    const target = new MemoryAdapter()
    const fresh = await makeService(target, 'bia')
    const report = await fresh.restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(report.imported).toBe(KNOWN_KEYS.length)
    expect(report.removed).toBe(0)

    const again = await fresh.createBackup()
    expect(again.data).toEqual(fullData)
    await fresh.close()
  })

  it('substitui o perfil: conjuntos ausentes no backup são removidos (nada de misturar dados)', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.set('settings', { theme: 'light' })
    await svc.set('terminal.history', ['antigo'])
    await svc.set('notes.items', [note('old', 'antiga')])

    const report: RestoreReport = await svc.restoreBackup({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      data: { settings: fullData.settings, 'notes.items': [note('n1', 'Backup')] },
    })
    expect(report.imported).toBe(2)
    expect(report.removed).toBe(1) // terminal.history não existe no backup
    expect(adapter.store.has('terminal.history')).toBe(false)
    expect((adapter.store.get('notes.items') as { id: string }[]).map((n) => n.id)).toEqual(['n1'])
    await svc.close()
  })

  it('atualiza os aplicativos abertos (assinantes) sem precisar recarregar', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('notes.items')
    await svc.ensureLoaded('fs.nodes')
    expect(svc.getSnapshot('notes.items').hasValue).toBe(false)

    await svc.restoreBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data: fullData })

    expect(svc.getSnapshot<typeof fullData['notes.items']>('notes.items').value?.[0].title).toBe('Backup')
    expect(svc.getSnapshot<typeof fsTree>('fs.nodes').value).toEqual(fsTree)
    await svc.close()
  })

  it('backup inválido é recusado por inteiro e nada é alterado', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.set('settings', { theme: 'ocean' })
    const before = new Map(adapter.store)

    await expect(
      svc.restoreBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        data: { settings: { theme: 'light' }, 'notes.items': { não: 'é lista' } },
      }),
    ).rejects.toMatchObject({ code: 'invalid' })
    expect(adapter.store).toEqual(before)

    await expect(svc.restoreBackup('não é json')).rejects.toMatchObject({ code: 'invalid' })
    await expect(svc.restoreBackup({ format: 'outro-app', version: 1, data: {} })).rejects.toMatchObject({ code: 'invalid' })
    await expect(
      svc.restoreBackup({ format: BACKUP_FORMAT, version: 999, data: { settings: {} } }),
    ).rejects.toMatchObject({ code: 'invalid' })
    await expect(
      svc.restoreBackup({ format: BACKUP_FORMAT, version: 2, data: { 'fs.nodes': [{ id: 'x' }] } }), // sem raiz
    ).rejects.toMatchObject({ code: 'invalid' })
    expect(adapter.store).toEqual(before)
    await svc.close()
  })

  it('falha no meio da escrita faz rollback: o perfil anterior permanece íntegro', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.set('settings', { theme: 'ocean', accent: '#fbbf24' })
    await svc.set('notes.items', [note('old', 'antiga')])

    // settings será gravado; fs.nodes falhará em seguida.
    adapter.failSetKey = 'fs.nodes'
    adapter.failSetKeyError = new Error('sem rede')

    await expect(
      svc.restoreBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        data: {
          settings: { theme: 'light' },
          'fs.nodes': fsTree,
          'calendar.events': [event('e1', '2027-01-15')],
        },
      }),
    ).rejects.toBeTruthy()

    expect(adapter.store.get('settings')).toEqual({ theme: 'ocean', accent: '#fbbf24' })
    expect(adapter.store.get('notes.items')).toEqual([note('old', 'antiga')])
    expect(adapter.store.has('calendar.events')).toBe(false)
    expectNoLeftovers(adapter, ['settings', 'notes.items'])
    await svc.close()
  })

  it('aceita o formato antigo (mapa direto chave → valor) e ignora chaves desconhecidas', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    const legacy = JSON.parse(
      '{"notes.items": [], "fs.cwd": "root", "site.token": "x", "__proto__": {"polluted": true}}',
    )
    const report = await svc.restoreBackup(legacy)
    expect(report.imported).toBe(2)
    expect(report.ignored.sort()).toEqual(['__proto__', 'site.token'].sort())
    expect(adapter.store.get('fs.cwd')).toBe('root')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()

    // Compatibilidade: importar um backup v1 (sem envelope) também funciona via importAll.
    const n = await svc.importAll({ 'terminal.history': ['help'] })
    expect(n).toBe(1)
    expect(adapter.store.get('terminal.history')).toEqual(['help'])
    await svc.close()
  })

  it('parseBackupInput separa dados válidos de chaves ignoradas', () => {
    const parsed = parseBackupInput({ 'notes.items': [], '../etc': 1, 'fs.nodes': [] })
    expect(Object.keys(parsed.data).sort()).toEqual(['fs.nodes', 'notes.items'])
    expect(parsed.ignored).toEqual(['../etc'])
    const v1 = parseBackupInput('{"settings": {"theme": "mono"}}')
    expect(v1.version).toBe(1)
    expect(v1.data.settings).toEqual({ theme: 'mono' })
  })
})

describe('StorageService — perfil diferente não enxerga backup de outro', () => {
  it('serviços de UIDs distintos não compartilham estado mesmo com o mesmo adaptador chamado por uid', async () => {
    // Aqui cada serviço tem seu próprio adaptador (como LocalAdapter(uid) tem namespace próprio).
    const a = new StorageService(profile('u-a'), null, new MemoryAdapter())
    const b = new StorageService(profile('u-b'), null, new MemoryAdapter())
    await a.init()
    await b.init()
    await a.ensureLoaded('settings')
    a.stage('settings', { theme: 'midnight' })
    await a.flush()
    await b.ensureLoaded('settings')
    expect(b.getSnapshot('settings').hasValue).toBe(false)
    await a.close()
    await b.close()
  })
})
