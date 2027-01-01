import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'

/**
 * Integração real (jsdom): Files e Terminal abertos ao mesmo tempo usando a
 * mesma chave persistida ("fs.nodes"). O que um grava o outro enxerga na hora,
 * sem recarregar e sem perder dados nas gravações seguintes.
 */
describe('Files ↔ Terminal compartilham o sistema de arquivos', () => {
  beforeEach(() => localStorage.clear())

  it('mkdir no Terminal aparece no Files; remover reflete nos dois; ação do Files aparece no Terminal', async () => {
    render(<App />)

    await waitFor(() => expect(screen.getByPlaceholderText(/visitante/i)).toBeTruthy(), { timeout: 4000 })
    fireEvent.change(screen.getByPlaceholderText(/visitante/i), { target: { value: 'Sharing' } })
    fireEvent.click(screen.getByRole('button', { name: /Entrar como visitante/i }))
    await waitFor(() => expect(screen.getByText('NEXUS Files')).toBeTruthy(), { timeout: 4000 })

    // abre Files
    fireEvent.click(screen.getByRole('button', { name: /Iniciar/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Files$/ }))
    await waitFor(() => expect(screen.getByText('boas-vindas.txt')).toBeTruthy(), { timeout: 3000 })

    // abre Terminal (segunda janela)
    fireEvent.click(screen.getByRole('button', { name: /Iniciar/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Terminal$/ }))
    const input = await waitFor(() => screen.getByLabelText('Entrada do terminal'), { timeout: 3000 })

    const run = (cmd: string) => {
      fireEvent.change(input, { target: { value: cmd } })
      fireEvent.keyDown(input, { key: 'Enter' })
    }

    // Terminal cria pasta → Files (já aberto) mostra imediatamente
    run('mkdir Projetos')
    await waitFor(() => expect(screen.getByText('Projetos')).toBeTruthy(), { timeout: 2000 })
    expect(screen.getByText('boas-vindas.txt')).toBeTruthy()

    // Files cria uma pasta → Terminal lista
    fireEvent.click(screen.getByRole('button', { name: /Nova pasta/i }))
    run('ls')
    await waitFor(() => expect(screen.getByText('Nova pasta/')).toBeTruthy(), { timeout: 2000 })

    // Terminal remove "Projetos" → some do Files
    run('rm Projetos')
    await waitFor(() => expect(screen.queryByText('Projetos')).toBeNull(), { timeout: 2000 })
    const filesShown = Array.from(document.querySelectorAll('.nx-fs-grid .nm')).map((el) => el.textContent)
    expect(filesShown).toContain('Nova pasta')
    expect(filesShown).not.toContain('Projetos')
  })
})
