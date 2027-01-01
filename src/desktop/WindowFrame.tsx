import { Suspense, useRef } from 'react'
import { Minus, Square, X } from 'lucide-react'
import type { WindowState } from '../types'
import { useWm } from '../core/wm/WmContext'
import { APP_MAP } from '../apps/registry'

const TASKBAR_H = 46

export default function WindowFrame({ win }: { win: WindowState }) {
  const { dispatch } = useWm()
  const meta = APP_MAP[win.appId]
  const Icon = meta.icon
  const areaW = window.innerWidth
  const areaH = window.innerHeight - TASKBAR_H

  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const rs = useRef<{
    dir: string
    sx: number
    sy: number
    x: number
    y: number
    w: number
    h: number
  } | null>(null)

  if (win.status === 'minimized') return null

  const maximize = () => dispatch({ type: 'toggleMax', id: win.id, areaW, areaH })

  const titleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (win.status === 'maximized') return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { dx: e.clientX - win.x, dy: e.clientY - win.y }
    dispatch({ type: 'focus', id: win.id })
  }
  const titleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    dispatch({
      type: 'move',
      id: win.id,
      x: Math.max(-win.w + 90, Math.min(areaW - 90, e.clientX - drag.current.dx)),
      y: Math.max(0, Math.min(areaH - 36, e.clientY - drag.current.dy)),
    })
  }
  const titleUp = () => {
    drag.current = null
  }

  const resizeHandle = (dir: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (win.status === 'maximized') return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      rs.current = { dir, sx: e.clientX, sy: e.clientY, x: win.x, y: win.y, w: win.w, h: win.h }
      dispatch({ type: 'focus', id: win.id })
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const r = rs.current
      if (!r) return
      const dx = e.clientX - r.sx
      const dy = e.clientY - r.sy
      dispatch({
        type: 'resize',
        id: win.id,
        w: dir.includes('e') ? r.w + dx : r.w,
        h: dir.includes('s') ? r.h + dy : r.h,
        x: dir.includes('w') ? r.x + dx : r.x,
        y: dir.includes('n') ? r.y + dy : r.y,
      })
    },
    onPointerUp: () => {
      rs.current = null
    },
  })

  const style: React.CSSProperties =
    win.status === 'maximized'
      ? { left: 0, top: 0, width: areaW, height: areaH, zIndex: win.z }
      : { left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z }

  const Comp = meta.component

  return (
    <div className={`nx-win ${win.status === 'maximized' ? 'maximized' : ''}`} style={style} onPointerDown={() => dispatch({ type: 'focus', id: win.id })}>
      <div
        className="nx-win-titlebar"
        onPointerDown={titleDown}
        onPointerMove={titleMove}
        onPointerUp={titleUp}
        onDoubleClick={maximize}
      >
        <span className="tic"><Icon size={14} /></span>
        <span className="t">{win.title}</span>
        <div className="nx-win-ctl">
          <button
            aria-label="Minimizar"
            onClick={(e) => {
              e.stopPropagation()
              dispatch({ type: 'minimize', id: win.id })
            }}
          >
            <Minus size={13} />
          </button>
          <button aria-label="Maximizar" onClick={(e) => { e.stopPropagation(); maximize() }}>
            <Square size={11} />
          </button>
          <button
            aria-label="Fechar"
            className="close"
            onClick={(e) => {
              e.stopPropagation()
              dispatch({ type: 'close', id: win.id })
            }}
          >
            <X size={14} />
          </button>
        </div>
      </div>
      <div className="nx-win-body">
        <Suspense fallback={<div className="nx-empty">Carregando aplicativo…</div>}>
          <Comp payload={win.payload} />
        </Suspense>
      </div>
      {win.status !== 'maximized' && (
        <>
          <div className="nx-win-resize e" {...resizeHandle('e')} />
          <div className="nx-win-resize s" {...resizeHandle('s')} />
          <div className="nx-win-resize se" {...resizeHandle('se')} />
          <div className="nx-win-resize n" {...resizeHandle('n')} />
          <div className="nx-win-resize w" {...resizeHandle('w')} />
          <div className="nx-win-resize ne" {...resizeHandle('ne')} />
          <div className="nx-win-resize sw" {...resizeHandle('sw')} />
          <div className="nx-win-resize nw" {...resizeHandle('nw')} />
        </>
      )}
    </div>
  )
}
