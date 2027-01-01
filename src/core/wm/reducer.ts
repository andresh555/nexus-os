import type { AppId, WindowState } from '../../types'

export interface WmState {
  windows: WindowState[]
  topZ: number
}

export type WmAction =
  | { type: 'open'; appId: AppId; title: string; w: number; h: number; payload?: Record<string, unknown>; id?: string; x?: number; y?: number }
  | { type: 'close'; id: string }
  | { type: 'focus'; id: string }
  | { type: 'minimize'; id: string }
  | { type: 'restore'; id: string }
  | { type: 'toggleMax'; id: string; areaW: number; areaH: number }
  | { type: 'move'; id: string; x: number; y: number }
  | { type: 'resize'; id: string; w: number; h: number; x?: number; y?: number }
  | { type: 'closeAll' }

const MIN_W = 280
const MIN_H = 180

function samePayload(a?: Record<string, unknown>, b?: Record<string, unknown>): boolean {
  const ka = Object.keys(a ?? {}).sort()
  const kb = Object.keys(b ?? {}).sort()
  if (ka.length !== kb.length) return false
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k])
}

export function cascade(index: number): { x: number; y: number } {
  const off = (index % 7) * 30
  return { x: 90 + off, y: 56 + off }
}

export function wmReducer(state: WmState, action: WmAction): WmState {
  switch (action.type) {
    case 'open': {
      const existing = state.windows.find(
        (w) => w.appId === action.appId && samePayload(w.payload, action.payload),
      )
      if (existing) {
        const z = state.topZ + 1
        return {
          topZ: z,
          windows: state.windows.map((w) =>
            w.id === existing.id ? { ...w, status: w.status === 'minimized' ? 'normal' : w.status, z } : w,
          ),
        }
      }
      const z = state.topZ + 1
      const pos = cascade(state.windows.length)
      const win: WindowState = {
        id: action.id ?? `win-${z}-${Math.random().toString(36).slice(2, 8)}`,
        appId: action.appId,
        title: action.title,
        x: action.x ?? pos.x,
        y: action.y ?? pos.y,
        w: action.w,
        h: action.h,
        z,
        status: 'normal',
        payload: action.payload,
      }
      return { topZ: z, windows: [...state.windows, win] }
    }

    case 'close':
      return { ...state, windows: state.windows.filter((w) => w.id !== action.id) }

    case 'focus': {
      const z = state.topZ + 1
      return {
        topZ: z,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, z } : w)),
      }
    }

    case 'minimize':
      return {
        ...state,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, status: 'minimized' } : w)),
      }

    case 'restore': {
      const z = state.topZ + 1
      return {
        topZ: z,
        windows: state.windows.map((w) =>
          w.id === action.id ? { ...w, status: 'normal', z } : w,
        ),
      }
    }

    case 'toggleMax': {
      return {
        ...state,
        windows: state.windows.map((w) => {
          if (w.id !== action.id) return w
          if (w.status === 'maximized') {
            const prev = w.prev ?? { x: w.x, y: w.y, w: w.w, h: w.h }
            return { ...w, status: 'normal' as const, x: prev.x, y: prev.y, w: prev.w, h: prev.h, prev: undefined }
          }
          return {
            ...w,
            status: 'maximized' as const,
            prev: { x: w.x, y: w.y, w: w.w, h: w.h },
            x: 0,
            y: 0,
            w: action.areaW,
            h: action.areaH,
          }
        }),
      }
    }

    case 'move':
      return {
        ...state,
        windows: state.windows.map((w) => (w.id === action.id ? { ...w, x: action.x, y: action.y } : w)),
      }

    case 'resize':
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id
            ? {
                ...w,
                w: Math.max(MIN_W, action.w),
                h: Math.max(MIN_H, action.h),
                x: Math.max(0, action.x ?? w.x),
                y: Math.max(0, action.y ?? w.y),
              }
            : w,
        ),
      }

    case 'closeAll':
      return { topZ: state.topZ, windows: [] }

    default:
      return state
  }
}
