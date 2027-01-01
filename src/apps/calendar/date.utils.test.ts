import { describe, expect, it } from 'vitest'
import { addMonths, dayNumber, monthMatrix, toKey, todayKey } from './date.utils'

describe('date.utils', () => {
  it('toKey e todayKey usam formato YYYY-MM-DD local', () => {
    expect(toKey(new Date(2027, 0, 5))).toBe('2027-01-05')
    expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('monthMatrix gera 42 células e 31 dias em janeiro de 2027', () => {
    const cells = monthMatrix(2027, 0)
    expect(cells).toHaveLength(42)
    expect(cells.filter(Boolean)).toHaveLength(31)
    expect(cells).toContain('2027-01-01')
    expect(cells).toContain('2027-01-31')
  })

  it('addMonths atravessa o fim do ano', () => {
    const d = addMonths(new Date(2027, 11, 1), 2)
    expect(d.getFullYear()).toBe(2028)
    expect(d.getMonth()).toBe(1)
  })

  it('dayNumber extrai o dia numérico da chave', () => {
    expect(dayNumber('2027-03-09')).toBe(9)
  })
})
