import { render, fireEvent } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import CalculatorApp from './CalculatorApp'

const display = () => document.querySelector('.nx-calc-display .val')?.textContent

describe('CalculatorApp', () => {
  it('calcula 2 + 3 = 5 sem eval', () => {
    render(<CalculatorApp />)
    fireEvent.click(screenBtn('2'))
    fireEvent.click(screenBtn('+'))
    fireEvent.click(screenBtn('3'))
    fireEvent.click(screenBtn('='))
    expect(display()).toBe('5')
  })

  it('calcula 6 × 7 = 42', () => {
    render(<CalculatorApp />)
    fireEvent.click(screenBtn('6'))
    fireEvent.click(screenBtn('×'))
    fireEvent.click(screenBtn('7'))
    fireEvent.click(screenBtn('='))
    expect(display()).toBe('42')
  })

  it('divisão por zero mostra Erro em vez de quebrar', () => {
    render(<CalculatorApp />)
    fireEvent.click(screenBtn('8'))
    fireEvent.click(screenBtn('÷'))
    fireEvent.click(screenBtn('0'))
    fireEvent.click(screenBtn('='))
    expect(display()).toBe('Erro')
  })
})

function screenBtn(name: string) {
  return document.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement
}
