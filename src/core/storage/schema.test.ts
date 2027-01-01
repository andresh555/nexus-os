import { describe, expect, it } from 'vitest'
import { KEY_SCHEMAS, DEFAULT_SETTINGS } from './schema'
import type { FsNode } from '../../apps/files/fs.service'

const root = (extra: Partial<FsNode> = {}): FsNode => ({
  id: 'root',
  parentId: null,
  name: 'Este PC',
  type: 'folder',
  createdAt: 1,
  updatedAt: 1,
  ...extra,
})

describe('schema — settings', () => {
  it('aceita preferências válidas sem reparos', () => {
    const v = KEY_SCHEMAS.settings.validate({
      theme: 'ocean',
      wallpaper: 'paper-sky',
      accent: '#22d3ee',
      iconSize: 56,
      taskbarLabels: false,
      userName: 'Ana',
    })
    expect(v).toMatchObject({ ok: true, repaired: false })
  })

  it('repara campos inválidos para o padrão em vez de quebrar a interface', () => {
    const v = KEY_SCHEMAS.settings.validate({ theme: 'hacker', wallpaper: 42, accent: 'vermelho', iconSize: 999, taskbarLabels: 'sim' })
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.repaired).toBe(true)
    expect(v.value).toEqual(DEFAULT_SETTINGS)
  })

  it('rejeita formato que não é objeto', () => {
    expect(KEY_SCHEMAS.settings.validate('x').ok).toBe(false)
    expect(KEY_SCHEMAS.settings.validate([]).ok).toBe(false)
  })
})

describe('schema — fs.nodes', () => {
  it('mantém uma árvore válida intacta', () => {
    const tree: FsNode[] = [
      root(),
      { id: 'd', parentId: 'root', name: 'Docs', type: 'folder', createdAt: 1, updatedAt: 1 },
      { id: 'f', parentId: 'd', name: 'a.txt', type: 'file', content: 'oi', createdAt: 1, updatedAt: 1 },
    ]
    const v = KEY_SCHEMAS['fs.nodes'].validate(tree)
    expect(v).toMatchObject({ ok: true, repaired: false })
    if (v.ok) expect(v.value).toEqual(tree)
  })

  it('rejeita (sem apagar) quando a raiz está ausente ou inválida', () => {
    expect(KEY_SCHEMAS['fs.nodes'].validate([]).ok).toBe(false)
    expect(KEY_SCHEMAS['fs.nodes'].validate([{ id: 'root', parentId: null, name: 'x', type: 'file' }]).ok).toBe(false)
    expect(KEY_SCHEMAS['fs.nodes'].validate({}).ok).toBe(false)
  })

  it('repara órfãos, ciclos, ids duplicados e entradas inválidas', () => {
    const dirty: unknown[] = [
      root(),
      { id: 'orfao', parentId: 'sumiu', name: 'órfão.txt', type: 'file', content: 'x' },
      { id: 'a', parentId: 'b', name: 'a', type: 'folder' },
      { id: 'b', parentId: 'a', name: 'b', type: 'folder' },
      { id: 'a', parentId: 'root', name: 'duplicado', type: 'folder' },
      { id: 'sem-nome', parentId: 'root', name: '   ', type: 'file' },
      'lixo',
      null,
      { id: 'pasta-com-conteudo', parentId: 'root', name: 'p', type: 'folder', content: 'não deveria existir' },
    ]
    const v = KEY_SCHEMAS['fs.nodes'].validate(dirty)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.repaired).toBe(true)
    const byId = new Map(v.value.map((n) => [n.id, n]))
    expect(byId.get('orfao')?.parentId).toBe('root') // órfão volta para a raiz
    expect(byId.get('sem-nome')).toBeUndefined()
    expect(v.value.filter((n) => n.id === 'a')).toHaveLength(1)
    expect(byId.get('pasta-com-conteudo')?.content).toBeUndefined()
    // nenhum ciclo: seguindo os pais de qualquer nó chega-se à raiz
    for (const n of v.value) {
      let cur: FsNode | undefined = n
      let steps = 0
      while (cur && cur.parentId !== null) {
        expect(steps++).toBeLessThan(v.value.length + 1)
        cur = byId.get(cur.parentId)
        if (cur && cur.id === n.id) steps = 999
      }
      expect(steps).toBeLessThan(999)
    }
  })

  it('quebra ciclos ligando o nó à raiz', () => {
    const v = KEY_SCHEMAS['fs.nodes'].validate([
      root(),
      { id: 'a', parentId: 'b', name: 'a', type: 'folder' },
      { id: 'b', parentId: 'a', name: 'b', type: 'folder' },
    ])
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.value.find((n) => n.id === 'a')?.parentId).toBe('root')
  })
})

describe('schema — notes / calendar / terminal / store', () => {
  it('notes: rejeita não-lista e normaliza entradas', () => {
    expect(KEY_SCHEMAS['notes.items'].validate({ ok: 1 }).ok).toBe(false)
    const v = KEY_SCHEMAS['notes.items'].validate([
      { id: 'n1', title: 'A', body: 'B', tags: ['x', 3], pinned: true, color: '#fff', createdAt: 1, updatedAt: 2 },
      { title: 'sem id' },
      null,
    ])
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.repaired).toBe(true)
    expect(v.value).toHaveLength(1)
    expect(v.value[0].tags).toEqual(['x'])
    expect(v.value[0].pinned).toBe(true)
  })

  it('calendar: descarta eventos sem data válida e normaliza horário', () => {
    expect(KEY_SCHEMAS['calendar.events'].validate('x').ok).toBe(false)
    const v = KEY_SCHEMAS['calendar.events'].validate([
      { id: 'e1', title: 'ok', dateKey: '2027-01-15', time: '09:30', color: '#fff', description: '', createdAt: 1 },
      { id: 'e2', title: 'sem hora', dateKey: '2027-01-16', time: '', color: '#fff', description: '', createdAt: 1 },
      { id: 'e3', title: 'hora inválida', dateKey: '2027-01-17', time: '25:99', color: '#fff', description: '', createdAt: 1 },
      { id: 'e4', title: 'data impossível', dateKey: '2027-02-30', time: '10:00', color: '#fff', description: '', createdAt: 1 },
      { id: 'e5', title: 'data vazia', dateKey: '', time: '10:00', color: '#fff', description: '', createdAt: 1 },
    ])
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.repaired).toBe(true)
    expect(v.value.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
    expect(v.value.find((e) => e.id === 'e2')?.time).toBe('00:00')
    expect(v.value.find((e) => e.id === 'e3')?.time).toBe('00:00')
  })

  it('terminal.history: só strings, no máximo 80', () => {
    expect(KEY_SCHEMAS['terminal.history'].validate('x').ok).toBe(false)
    const many = Array.from({ length: 90 }, (_, i) => `c${i}`)
    const v = KEY_SCHEMAS['terminal.history'].validate([...many, 7])
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.value).toHaveLength(80)
    expect(v.value.every((x) => typeof x === 'string')).toBe(true)
  })

  it('store.installed: apenas booleanos', () => {
    expect(KEY_SCHEMAS['store.installed'].validate([]).ok).toBe(false)
    const v = KEY_SCHEMAS['store.installed'].validate({ files: true, notes: 'sim', calc: false })
    expect(v).toMatchObject({ ok: true, repaired: true })
    if (v.ok) expect(v.value).toEqual({ files: true, calc: false })
  })
})
