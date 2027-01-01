import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalAdapter, clearLocalProfile } from './local.adapter'

beforeEach(() => localStorage.clear())

describe('LocalAdapter', () => {
  it('grava e lê valores serializados por perfil', async () => {
    const a = new LocalAdapter('uid-a')
    await a.init()
    await a.set('settings', { theme: 'light' })
    expect(await a.get<{ theme: string }>('settings')).toEqual({ theme: 'light' })
  })

  it('isola dados entre perfis (mesma chave, UIDs diferentes)', async () => {
    const a = new LocalAdapter('uid-a')
    const b = new LocalAdapter('uid-b')
    await a.set('notes.items', [1])
    await b.set('notes.items', [2])
    expect(await a.get<number[]>('notes.items')).toEqual([1])
    expect(await b.get<number[]>('notes.items')).toEqual([2])
  })

  it('remove chave e lista com prefixo', async () => {
    const a = new LocalAdapter('uid-a')
    await a.set('fs.nodes', [])
    await a.set('notes.items', [])
    await a.remove('fs.nodes')
    expect(await a.get('fs.nodes')).toBeNull()
    expect(await a.listKeys('notes')).toEqual(['notes.items'])
  })

  it('clearLocalProfile apaga somente o próprio perfil', async () => {
    const a = new LocalAdapter('uid-a')
    const b = new LocalAdapter('uid-b')
    await a.set('k', 1)
    await b.set('k', 2)
    clearLocalProfile('uid-a')
    expect(await a.get('k')).toBeNull()
    expect(await b.get('k')).toBe(2)
  })

  it('retorna null para chave inexistente e rejeita JSON corrompido SEM apagar o dado', async () => {
    const a = new LocalAdapter('uid-a')
    expect(await a.get('missing')).toBeNull()
    localStorage.setItem('nexus.v1:uid-a:broken', '{not json')
    // Antes: devolvia null (parecia "vazio") e o próximo salvamento apagava o original.
    await expect(a.get('broken')).rejects.toMatchObject({ code: 'corrupt' })
    expect(localStorage.getItem('nexus.v1:uid-a:broken')).toBe('{not json')
  })

  it('traduz cota esgotada em StorageError de código quota', async () => {
    const a = new LocalAdapter('uid-q')
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      const e = new Error('cheio')
      e.name = 'QuotaExceededError'
      throw e
    })
    try {
      await expect(a.set('notes.items', [1, 2, 3])).rejects.toMatchObject({ code: 'quota' })
    } finally {
      spy.mockRestore()
    }
  })
})
