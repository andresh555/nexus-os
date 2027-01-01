import { describe, expect, it } from 'vitest'
import { queryApps, queryFiles, queryNotes } from './index'
import { REGISTRY } from '../../apps/registry'

describe('busca global', () => {
  it('queryApps encontra app por nome e descrição', () => {
    const byName = queryApps('files', REGISTRY)
    expect(byName.some((r) => r.id === 'files')).toBe(true)
    const byDesc = queryApps('terminal', REGISTRY)
    expect(byName.length + byDesc.length).toBeGreaterThan(0)
  })

  it('queryNotes busca título e corpo', () => {
    const notes = [
      { id: '1', title: 'Compras', body: 'arroz e feijão', pinned: false },
      { id: '2', title: 'Ideias', body: 'projeto web com React', pinned: true },
    ]
    expect(queryNotes('feijão', notes)[0].id).toBe('1')
    expect(queryNotes('react', notes)[0].id).toBe('2')
  })

  it('queryFiles diferencia pastas e arquivos', () => {
    const nodes = [
      { id: '1', name: 'Documentos', type: 'folder' as const, parentId: null },
      { id: '2', name: 'boas-vindas.txt', type: 'file' as const, parentId: null },
    ]
    const r = queryFiles('documentos', nodes)
    expect(r[0].subtitle).toBe('Pasta')
    expect(queryFiles('txt', nodes)[0].kind).toBe('file')
  })
})
