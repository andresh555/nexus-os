import { useCallback, useEffect, useState } from 'react'
import { Delete } from 'lucide-react'

type Op = '+' | '-' | '×' | '÷'

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+': return a + b
    case '-': return a - b
    case '×': return a * b
    case '÷': return b === 0 ? NaN : a / b
  }
}

function fmt(n: number): string {
  if (Number.isNaN(n)) return 'Erro'
  if (!Number.isFinite(n)) return 'Muito grande'
  const s = String(parseFloat(n.toPrecision(12)))
  return s
}

/**
 * Calculadora sem eval: lógica de dois operandos com estado explícito.
 */
export default function CalculatorApp() {
  const [display, setDisplay] = useState('0')
  const [prev, setPrev] = useState<number | null>(null)
  const [op, setOp] = useState<Op | null>(null)
  const [fresh, setFresh] = useState(true)

  const digit = useCallback(
    (d: string) => {
      if (fresh) {
        setDisplay(d)
        setFresh(false)
      } else {
        setDisplay(display === '0' ? d : display + d)
      }
    },
    [display, fresh],
  )

  const dot = useCallback(() => {
    if (fresh) {
      setDisplay('0.')
      setFresh(false)
    } else if (!display.includes('.')) setDisplay(display + '.')
  }, [display, fresh])

  const chooseOp = useCallback(
    (next: Op) => {
      const v = parseFloat(display)
      if (Number.isNaN(v)) return
      if (prev !== null && op && !fresh) {
        const r = compute(prev, v, op)
        setPrev(r)
        setDisplay(fmt(r))
      } else {
        setPrev(v)
      }
      setOp(next)
      setFresh(true)
    },
    [display, prev, op, fresh],
  )

  const equals = useCallback(() => {
    if (prev === null || !op) return
    const v = parseFloat(display)
    const r = compute(prev, v, op)
    setDisplay(fmt(r))
    setPrev(null)
    setOp(null)
    setFresh(true)
  }, [prev, op, display])

  const clearAll = useCallback(() => {
    setDisplay('0')
    setPrev(null)
    setOp(null)
    setFresh(true)
  }, [])

  const backspace = useCallback(() => {
    if (fresh) return
    setDisplay((d) => (d.length <= 1 || (d.length === 2 && d.startsWith('-')) ? '0' : d.slice(0, -1)))
  }, [fresh])

  const negate = useCallback(() => {
    setDisplay((d) => (d.startsWith('-') ? d.slice(1) : d === '0' ? d : '-' + d))
  }, [])

  const percent = useCallback(() => {
    const v = parseFloat(display)
    if (!Number.isNaN(v)) setDisplay(fmt(v / 100))
  }, [display])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (/^[0-9]$/.test(e.key)) digit(e.key)
      else if (e.key === '.') dot()
      else if (e.key === '+') chooseOp('+')
      else if (e.key === '-') chooseOp('-')
      else if (e.key === '*') chooseOp('×')
      else if (e.key === '/') { e.preventDefault(); chooseOp('÷') }
      else if (e.key === 'Enter' || e.key === '=') equals()
      else if (e.key === 'Backspace') backspace()
      else if (e.key === 'Escape') clearAll()
      else if (e.key === '%') percent()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [digit, dot, chooseOp, equals, backspace, clearAll, percent])

  const expr = prev !== null && op ? `${fmt(prev)} ${op}` : ''

  const keys: { label: string; action: () => void; cls?: string; icon?: boolean }[] = [
    { label: 'C', action: clearAll, cls: 'op' },
    { label: '±', action: negate, cls: 'op' },
    { label: '%', action: percent, cls: 'op' },
    { label: '÷', action: () => chooseOp('÷'), cls: 'op' },
    { label: '7', action: () => digit('7') },
    { label: '8', action: () => digit('8') },
    { label: '9', action: () => digit('9') },
    { label: '×', action: () => chooseOp('×'), cls: 'op' },
    { label: '4', action: () => digit('4') },
    { label: '5', action: () => digit('5') },
    { label: '6', action: () => digit('6') },
    { label: '−', action: () => chooseOp('-'), cls: 'op' },
    { label: '1', action: () => digit('1') },
    { label: '2', action: () => digit('2') },
    { label: '3', action: () => digit('3') },
    { label: '+', action: () => chooseOp('+'), cls: 'op' },
    { label: '0', action: () => digit('0') },
    { label: '.', action: dot },
    { label: '⌫', action: backspace, icon: true },
    { label: '=', action: equals, cls: 'eq' },
  ]

  return (
    <div className="nx-calc">
      <div className="nx-calc-display">
        <div className="expr">{expr}</div>
        <div className="val">{display}</div>
      </div>
      <div className="nx-calc-keys">
        {keys.map((k, i) => (
          <button key={i} className={k.cls ?? ''} onClick={k.action} aria-label={k.label}>
            {k.icon ? <Delete size={18} /> : k.label}
          </button>
        ))}
      </div>
    </div>
  )
}
