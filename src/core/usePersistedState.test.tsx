import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StorageContext } from './storage/StorageContext'
import { usePersistedState, useStorageHealth } from './usePersistedState'
import { StorageGate } from './StorageGate'
import SaveIndicator from '../desktop/SaveIndicator'
import { NotifyProvider } from './notify/NotifyContext'
import { SAVE_DEBOUNCE_MS } from './storage/service'
import { MemoryAdapter, deferred, makeService, sleep } from './storage/test-adapter'

interface Note {
  id: string
  title: string
  body: string
  tags: string[]
  pinned: boolean
  color: string
  createdAt: number
  updatedAt: number
}

const makeNote = (i: number): Note => ({
  id: `n${i}`,
  title: `Nota ${i}`,
  body: '',
  tags: [],
  pinned: false,
  color: 'transparent',
  createdAt: 1,
  updatedAt: 1,
})

function Editor() {
  const [items, setItems, ready] = usePersistedState<Note[]>('notes.items', () => [])
  return (
    <div>
      <span data-testid="a-ready">{String(ready)}</span>
      <span data-testid="a-count">{items.length}</span>
      <button data-testid="a-add" onClick={() => setItems((prev) => [...prev, makeNote(prev.length + 1)])}>
        add
      </button>
    </div>
  )
}

function Viewer() {
  const [items, , ready] = usePersistedState<Note[]>('notes.items', () => [])
  return (
    <div>
      <span data-testid="b-ready">{String(ready)}</span>
      <span data-testid="b-count">{items.length}</span>
    </div>
  )
}

function Prefs() {
  const [prefs, setPrefs] = usePersistedState<{ theme: string; accent: string }>(
    'settings',
    () => ({ theme: 'aurora', accent: '#6366f1' }),
  )
  return (
    <div>
      <span data-testid="theme">{prefs.theme}</span>
      <span data-testid="accent">{prefs.accent}</span>
      <button data-testid="set-theme" onClick={() => setPrefs((p) => ({ ...p, theme: 'ocean' }))}>
        tema
      </button>
      <button data-testid="set-accent" onClick={() => setPrefs((p) => ({ ...p, accent: '#22d3ee' }))}>
        cor
      </button>
    </div>
  )
}

describe('usePersistedState — compartilhamento entre componentes', () => {
  it('alteração em um componente aparece imediatamente no outro que usa a mesma chave', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    render(
      <StorageContext.Provider value={svc}>
        <Editor />
        <Viewer />
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('a-ready').textContent).toBe('true'))
    await waitFor(() => expect(screen.getByTestId('b-ready').textContent).toBe('true'))

    fireEvent.click(screen.getByTestId('a-add'))
    expect(screen.getByTestId('a-count').textContent).toBe('1')
    expect(screen.getByTestId('b-count').textContent).toBe('1') // sem recarregar, sem gravação
    expect(adapter.setCalls).toBe(0)
    await svc.close()
  })

  it('updates funcionais em sequência no mesmo tique preservam os dois campos', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    render(
      <StorageContext.Provider value={svc}>
        <Prefs />
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('theme').textContent).toBe('aurora'))
    fireEvent.click(screen.getByTestId('set-theme'))
    fireEvent.click(screen.getByTestId('set-accent'))
    expect(screen.getByTestId('theme').textContent).toBe('ocean')
    expect(screen.getByTestId('accent').textContent).toBe('#22d3ee')
    await svc.flush()
    expect(adapter.store.get('settings')).toMatchObject({ theme: 'ocean', accent: '#22d3ee' })
    await svc.close()
  })

  it('fechar o componente logo após editar NÃO perde a gravação pendente', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    const { unmount } = render(
      <StorageContext.Provider value={svc}>
        <Editor />
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('a-ready').textContent).toBe('true'))

    fireEvent.click(screen.getByTestId('a-add'))
    unmount() // janela fechada dentro do debounce

    await sleep(SAVE_DEBOUNCE_MS + 80)
    expect(adapter.store.get('notes.items')).toEqual([makeNote(1)])
    await svc.close()
  })

  it('remontar (recarregar) restaura o valor persistido', async () => {
    const adapter = new MemoryAdapter()
    const s1 = await makeService(adapter)
    const first = render(
      <StorageContext.Provider value={s1}>
        <Editor />
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('a-ready').textContent).toBe('true'))
    fireEvent.click(screen.getByTestId('a-add'))
    fireEvent.click(screen.getByTestId('a-add'))
    await s1.close()
    first.unmount()
    expect(adapter.store.get('notes.items')).toEqual([makeNote(1), makeNote(2)])

    const s2 = await makeService(adapter)
    render(
      <StorageContext.Provider value={s2}>
        <Viewer />
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByTestId('b-ready').textContent).toBe('true'))
    expect(screen.getByTestId('b-count').textContent).toBe('2')
    await s2.close()
  })

  it('antes do carregamento terminar o setter recusa a escrita (não grava um estado provisório)', async () => {
    const adapter = new MemoryAdapter()
    const originalGet = adapter.get.bind(adapter)
    const gate = deferred()
    adapter.get = async <T,>(key: string): Promise<T | null> => {
      await gate.promise
      return originalGet<T>(key)
    }
    const svc = await makeService(adapter)

    render(
      <StorageContext.Provider value={svc}>
        <Editor />
      </StorageContext.Provider>,
    )
    expect(screen.getByTestId('a-ready').textContent).toBe('false')
    fireEvent.click(screen.getByTestId('a-add'))
    expect(screen.getByTestId('a-count').textContent).toBe('0')
    expect(adapter.setCalls).toBe(0)

    gate.resolve()
    await waitFor(() => expect(screen.getByTestId('a-ready').textContent).toBe('true'))
    expect(screen.getByTestId('a-count').textContent).toBe('0')
    await svc.close()
  })
})

describe('StorageGate e indicador de salvamento', () => {
  it('erro de leitura mostra aviso e "Tentar novamente" recupera os dados', async () => {
    const adapter = new MemoryAdapter()
    adapter.store.set('settings', { theme: 'ocean' })
    adapter.failNextGet = new Error('rede instável')
    const svc = await makeService(adapter)

    render(
      <StorageContext.Provider value={svc}>
        <StorageGate keys={['settings']}>
          <div data-testid="content">conteúdo carregado</div>
        </StorageGate>
      </StorageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByText(/Não foi possível carregar seus dados/i)).toBeTruthy())
    expect(screen.queryByTestId('content')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }))
    await waitFor(() => expect(screen.getByTestId('content')).toBeTruthy())
    await svc.close()
  })

  it('indicador mostra "Não salvo" em falha de gravação e "Salvo" após nova tentativa', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')

    render(
      <StorageContext.Provider value={svc}>
        <NotifyProvider>
          <SaveIndicator />
        </NotifyProvider>
      </StorageContext.Provider>,
    )

    const quota = new Error('cheio')
    quota.name = 'QuotaExceededError'
    adapter.failNextSet = quota

    await act(async () => {
      svc.stage('terminal.history', ['ls'])
      await svc.flush()
    })

    await waitFor(() => expect(screen.getByRole('button', { name: /Estado do salvamento: Não salvo/i })).toBeTruthy())

    // abre os detalhes e tenta novamente
    fireEvent.click(screen.getByRole('button', { name: /Estado do salvamento: Não salvo/i }))
    expect(screen.getByText(/armazenamento está cheio/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }))

    await waitFor(() => expect(adapter.store.get('terminal.history')).toEqual(['ls']))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Não salvo/i })).toBeNull())
    expect(screen.getByRole('button', { name: /Estado do salvamento: Salvo/i })).toBeTruthy()
    await svc.close()
  })

  it('fase "Salvando…" aparece enquanto há gravação pendente', async () => {
    const adapter = new MemoryAdapter()
    const svc = await makeService(adapter)
    await svc.ensureLoaded('terminal.history')
    function HealthProbe() {
      const h = useStorageHealth()
      return <span data-testid="phase">{h.phase}</span>
    }
    render(
      <StorageContext.Provider value={svc}>
        <HealthProbe />
      </StorageContext.Provider>,
    )
    expect(screen.getByTestId('phase').textContent).toBe('idle')
    await act(async () => {
      svc.stage('terminal.history', ['pwd'])
    })
    expect(screen.getByTestId('phase').textContent).toBe('saving')
    await act(async () => {
      await svc.flush()
    })
    expect(screen.getByTestId('phase').textContent).toBe('saved')
    await svc.close()
  })
})
