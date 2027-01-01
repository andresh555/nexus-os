import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'

/**
 * Smoke de integração: boot → entrada local → desktop → abertura de janela.
 * Não substitui o teste manual no navegador, mas valida o fluxo principal
 * sem depender de serviços externos.
 */
describe('smoke de integração NEXUS OS', () => {
  beforeEach(() => localStorage.clear())

  it('boot, login como visitante, desktop e abertura de aplicativo', async () => {
    render(<App />)

    await waitFor(() => expect(screen.getByPlaceholderText(/visitante/i)).toBeTruthy(), { timeout: 4000 })

    fireEvent.change(screen.getByPlaceholderText(/visitante/i), { target: { value: 'Tester' } })
    fireEvent.click(screen.getByRole('button', { name: /Entrar como visitante/i }))

    await waitFor(() => expect(screen.getByText('NEXUS Files')).toBeTruthy(), { timeout: 4000 })

    expect(screen.getByText('NEXUS Terminal')).toBeTruthy()
    expect(screen.getByText('NEXUS Store')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Iniciar/i }))
    fireEvent.click(screen.getByText('Terminal'))

    await waitFor(() => expect(screen.getByText(/sandbox seguro/i)).toBeTruthy(), { timeout: 3000 })
  })
})
