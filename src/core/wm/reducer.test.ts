import { describe, expect, it } from 'vitest'
import { wmReducer, type WmState } from './reducer'

const base: WmState = { windows: [], topZ: 0 }

describe('wmReducer — gerenciador de janelas', () => {
  it('abre janela com posição em cascata e z inicial', () => {
    const s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    expect(s.windows).toHaveLength(1)
    expect(s.windows[0].status).toBe('normal')
    expect(s.windows[0].z).toBe(1)
  })

  it('focar janela eleva o z para o topo', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    s = wmReducer(s, { type: 'open', appId: 'notes', title: 'Notes', w: 600, h: 400, id: 'w2' })
    s = wmReducer(s, { type: 'focus', id: 'w1' })
    const w1 = s.windows.find((w) => w.id === 'w1')!
    expect(w1.z).toBe(s.topZ)
  })

  it('minimizar e restaurar mudam o status', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    s = wmReducer(s, { type: 'minimize', id: 'w1' })
    expect(s.windows[0].status).toBe('minimized')
    s = wmReducer(s, { type: 'restore', id: 'w1' })
    expect(s.windows[0].status).toBe('normal')
  })

  it('maximizar guarda retorno e restaurar restaura a geometria', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    const before = { ...s.windows[0] }
    s = wmReducer(s, { type: 'toggleMax', id: 'w1', areaW: 1200, areaH: 700 })
    expect(s.windows[0].status).toBe('maximized')
    expect(s.windows[0].w).toBe(1200)
    s = wmReducer(s, { type: 'toggleMax', id: 'w1', areaW: 1200, areaH: 700 })
    expect(s.windows[0].status).toBe('normal')
    expect(s.windows[0].w).toBe(before.w)
  })

  it('abrir o mesmo app sem payload reutiliza a janela existente', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    s = wmReducer(s, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480 })
    expect(s.windows).toHaveLength(1)
  })

  it('resize aplica mínimo e close remove a janela', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1' })
    s = wmReducer(s, { type: 'resize', id: 'w1', w: 100, h: 80 })
    expect(s.windows[0].w).toBeGreaterThanOrEqual(280)
    s = wmReducer(s, { type: 'close', id: 'w1' })
    expect(s.windows).toHaveLength(0)
  })

  it('resize nunca deixa a janela fora da área visível (x/y >= 0)', () => {
    let s = wmReducer(base, { type: 'open', appId: 'files', title: 'Files', w: 700, h: 480, id: 'w1', x: 90, y: 56 })
    s = wmReducer(s, { type: 'resize', id: 'w1', w: 320, h: 220, x: -120, y: -40 })
    expect(s.windows[0].x).toBe(0)
    expect(s.windows[0].y).toBe(0)
  })
})
