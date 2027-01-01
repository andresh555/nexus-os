/** Utilitários de data do calendário (sem dependência externa). */

export function toKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayKey(): string {
  return toKey(new Date())
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

/** Matriz de 6 semanas (42 células) com a chave `YYYY-MM-DD` do dia, ou null fora do mês. */
export function monthMatrix(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1)
  const startOffset = (first.getDay() + 6) % 7 // segunda-feira = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: (string | null)[] = []
  for (let i = 0; i < 42; i++) {
    const dayNum = i - startOffset + 1
    if (dayNum < 1 || dayNum > daysInMonth) cells.push(null)
    else cells.push(toKey(new Date(year, month, dayNum)))
  }
  return cells
}

export function monthTitle(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
}

export function dayNumber(key: string): number {
  return Number(key.split('-')[2])
}
