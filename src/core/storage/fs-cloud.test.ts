import { describe, expect, it } from 'vitest'
import {
  FILE_MAX_CHARS,
  PART_MAX_CHARS,
  assembleFsNodes,
  buildCloudMeta,
  joinParts,
  partCount,
  partDocId,
  planFsWrite,
  splitContent,
} from './fs-cloud'
import type { FsNode } from '../../apps/files/fs.service'

const base: FsNode[] = [
  { id: 'root', parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
  { id: 'a', parentId: 'root', name: 'a.txt', type: 'file', mime: 'text/plain', content: 'abc', createdAt: 1, updatedAt: 1 },
  { id: 'b', parentId: 'root', name: 'b.bin', type: 'file', mime: 'application/octet-stream', content: 'x'.repeat(PART_MAX_CHARS + 5), createdAt: 1, updatedAt: 1 },
]

describe('fs-cloud — divisão em partes', () => {
  it('conteúdo pequeno fica em uma parte; grande é dividido em PART_MAX_CHARS', () => {
    expect(splitContent('')).toEqual([])
    expect(splitContent('abc')).toEqual(['abc'])
    const big = 'y'.repeat(PART_MAX_CHARS * 2 + 1)
    const parts = splitContent(big)
    expect(parts).toHaveLength(3)
    expect(parts[0]).toHaveLength(PART_MAX_CHARS)
    expect(joinParts(parts)).toBe(big)
  })

  it('não quebra pares substitutos (emoji) na fronteira entre partes', () => {
    const content = 'a'.repeat(PART_MAX_CHARS - 1) + '😀' + 'fim'
    const parts = splitContent(content)
    expect(parts.length).toBe(2)
    // nenhuma parte termina com metade de um par substituto
    for (const p of parts) expect(/[\uD800-\uDBFF]$/.test(p)).toBe(false)
    expect(joinParts(parts)).toBe(content)
  })

  it('partCount e nome do documento da parte', () => {
    expect(partCount('')).toBe(0)
    expect(partCount(undefined)).toBe(0)
    expect(partCount('abc')).toBe(1)
    expect(partCount('x'.repeat(PART_MAX_CHARS + 1))).toBe(2)
    expect(partDocId(0)).toBe('000000')
    expect(partDocId(12)).toBe('000012')
  })

  it('limite por arquivo é coerente com o número de partes', () => {
    expect(Math.ceil(FILE_MAX_CHARS / PART_MAX_CHARS)).toBe(20)
  })
})

describe('fs-cloud — metadados separados do conteúdo', () => {
  it('o documento de metadados não contém o conteúdo dos arquivos', () => {
    const meta = buildCloudMeta(base)
    const json = JSON.stringify(meta)
    expect(json).not.toContain('"content"')
    expect(json).not.toContain('abc')
    const b = meta.nodes.find((n) => n.id === 'b')!
    expect(b.size).toBe(PART_MAX_CHARS + 5)
    expect(b.parts).toBe(2)
    expect(meta.nodes.find((n) => n.id === 'a')?.parts).toBe(1)
    expect(meta.nodes.find((n) => n.id === 'root')?.parts).toBe(0)
    expect(json.length).toBeLessThan(2000)
  })

  it('plano de gravação envia só o que mudou e remove o que sumiu', () => {
    const known = new Map<string, string>([
      ['a', 'abc'], // inalterado
      ['b', 'x'.repeat(PART_MAX_CHARS + 5)], // inalterado
      ['c', 'conteúdo de arquivo removido'],
    ])
    const nodes: FsNode[] = [
      ...base,
      { id: 'd', parentId: 'root', name: 'novo.txt', type: 'file', content: 'novo', createdAt: 2, updatedAt: 2 },
    ]
    const plan = planFsWrite(nodes, known, 123)
    expect(plan.put.map((p) => p.nodeId)).toEqual(['d'])
    expect(plan.remove).toEqual(['c'])
    expect(plan.meta.nodes.find((n) => n.id === 'd')).toMatchObject({ size: 4, parts: 1 })
    expect(plan.meta.updatedAt).toBe(123)
  })

  it('alteração em um arquivo gera plano apenas para ele', () => {
    const known = new Map<string, string>([
      ['a', 'abc'],
      ['b', base[2].content!],
    ])
    const changed: FsNode[] = base.map((n) => (n.id === 'a' ? { ...n, content: 'abc editado', updatedAt: 9 } : n))
    const plan = planFsWrite(changed, known)
    expect(plan.put.map((p) => p.nodeId)).toEqual(['a'])
    expect(plan.put[0].parts).toEqual(['abc editado'])
    expect(plan.remove).toEqual([])
  })

  it('arquivo esvaziado ou transformado em pasta tem o conteúdo removido', () => {
    const known = new Map<string, string>([
      ['a', 'abc'],
      ['b', base[2].content!],
    ])
    const nodes: FsNode[] = [
      base[0],
      { ...base[1], content: '' },
      { ...base[2], type: 'folder', content: undefined },
    ]
    const plan = planFsWrite(nodes, known)
    expect(plan.put).toEqual([])
    expect(plan.remove.sort()).toEqual(['a', 'b'])
  })

  it('assembleFsNodes reconstrói os nós com o mesmo conteúdo', () => {
    const meta = buildCloudMeta(base)
    const contents = new Map([
      ['a', 'abc'],
      ['b', base[2].content!],
    ])
    const rebuilt = assembleFsNodes(meta, contents)
    expect(rebuilt).toEqual(base)
  })

  it('assembleFsNodes trata arquivo sem partes como vazio', () => {
    const meta = buildCloudMeta([base[0], { ...base[1], content: '' }])
    const rebuilt = assembleFsNodes(meta, new Map())
    expect(rebuilt[1].content).toBe('')
  })
})
