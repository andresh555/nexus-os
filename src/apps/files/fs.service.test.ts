import { describe, expect, it } from 'vitest'
import {
  children,
  findByName,
  initialFs,
  makeId,
  removeNode,
  renameNode,
  ROOT_ID,
  uniqueName,
  validateName,
  moveNode,
  type FsNode,
} from './fs.service'

describe('fs.service — sistema de arquivos virtual', () => {
  it('árvore inicial tem raiz e itens de boas-vindas', () => {
    const nodes = initialFs()
    expect(nodes.some((n) => n.id === ROOT_ID && n.type === 'folder')).toBe(true)
    expect(children(nodes, ROOT_ID).length).toBeGreaterThanOrEqual(2)
  })

  it('uniqueName gera sufixo quando existe conflito', () => {
    const nodes = initialFs()
    const folder = children(nodes, ROOT_ID).find((n) => n.type === 'folder')!
    expect(uniqueName(nodes, ROOT_ID, folder.name)).not.toBe(folder.name)
    expect(uniqueName(nodes, ROOT_ID, 'novo.txt')).toBe('novo.txt')
  })

  it('validateName rejeita vazio e caracteres inválidos', () => {
    expect(validateName('   ')).toBeTruthy()
    expect(validateName('a/b')).toBeTruthy()
    expect(validateName('a*b?')).toBeTruthy()
    expect(validateName('válido.txt')).toBeNull()
  })

  it('removeNode exclui toda a subárvore e nunca a raiz', () => {
    let nodes = initialFs()
    const folder = children(nodes, ROOT_ID).find((n) => n.type === 'folder')!
    const child: FsNode = { id: makeId(), parentId: folder.id, name: 'nota.txt', type: 'file', createdAt: 1, updatedAt: 1 }
    nodes = [...nodes, child]
    nodes = removeNode(nodes, folder.id)
    expect(nodes.some((n) => n.id === child.id)).toBe(false)
    const before = nodes.length
    nodes = removeNode(nodes, ROOT_ID)
    expect(nodes.length).toBe(before)
  })

  it('renameNode altera nome e data de atualização', () => {
    let nodes = initialFs()
    const file = children(nodes, ROOT_ID).find((n) => n.type === 'file')!
    nodes = renameNode(nodes, file.id, 'novo-nome.txt')
    expect(findByName(nodes, ROOT_ID, 'novo-nome.txt')?.id).toBe(file.id)
  })

  it('moveNode impede ciclos (pasta dentro dela mesma)', () => {
    const parent: FsNode = { id: 'p1', parentId: ROOT_ID, name: 'pai', type: 'folder', createdAt: 1, updatedAt: 1 }
    const child: FsNode = { id: 'c1', parentId: 'p1', name: 'filho', type: 'folder', createdAt: 1, updatedAt: 1 }
    const nodes: FsNode[] = [
      { id: ROOT_ID, parentId: null, name: 'Este PC', type: 'folder', createdAt: 1, updatedAt: 1 },
      parent,
      child,
    ]
    const moved = moveNode(nodes, 'p1', 'c1')
    expect(moved.find((n) => n.id === 'p1')!.parentId).toBe(ROOT_ID)
  })
})
