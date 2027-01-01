import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useStorage } from './storage/StorageContext'
import type { KeySnapshot, StorageHealth, StorageService } from './storage/service'

/**
 * Estado persistido e COMPARTILHADO por chave.
 *
 * Todos os componentes que usam a mesma chave (ex.: Files e Terminal com
 * "fs.nodes") leem e escrevem o mesmo estado: uma alteração feita em um aparece
 * imediatamente no outro. A gravação é debounced (250 ms) e enfileirada pelo
 * StorageService — o timer não pertence ao componente, então fechar a janela
 * não descarta a gravação.
 *
 * Retorna [valor, setter, pronto]. O setter devolve false quando os dados ainda
 * não foram carregados (nesse caso a escrita é recusada para não sobrescrever
 * dados que ainda não chegaram).
 */
export function usePersistedState<T>(
  key: string,
  fallback: () => T,
): [T, (next: T | ((prev: T) => T)) => boolean, boolean] {
  const storage = useStorage()
  const [fallbackValue] = useState<T>(fallback)
  const snap = useKeySnapshot<T>(storage, key)

  const set = useCallback(
    (next: T | ((prev: T) => T)): boolean => {
      return storage.stage<T>(key, (prev) => {
        const base = (prev !== undefined ? prev : fallbackValue) as T
        return typeof next === 'function' ? (next as (p: T) => T)(base) : next
      })
    },
    [storage, key, fallbackValue],
  )

  const value = snap.hasValue && snap.value !== undefined ? (snap.value as T) : fallbackValue
  return [value, set, snap.ready]
}

/** Instantâneo reativo de uma chave (carregamento, erro, gravação em andamento). */
export function useKeySnapshot<T = unknown>(storage: StorageService, key: string): KeySnapshot<T> {
  const [snap, setSnap] = useState<KeySnapshot<T>>(() => storage.getSnapshot<T>(key))
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const sync = () => {
      if (alive.current) setSnap(storage.getSnapshot<T>(key))
    }
    const unsub = storage.subscribeKey(key, sync)
    sync()
    void storage.ensureLoaded(key).then(sync)
    return () => {
      alive.current = false
      unsub()
    }
  }, [storage, key])

  return snap
}

export interface KeysGateState {
  ready: boolean
  error: import('./storage/errors').StorageError | null
  failedKey: string | null
}

/** Estado agregado de várias chaves (usado pelo StorageGate). */
export function useKeysSnapshot(keys: string[]): KeysGateState {
  const storage = useStorage()
  const sig = keys.join('|')
  const compute = (): KeysGateState => {
    for (const key of keys) {
      const s = storage.getSnapshot(key)
      if (s.error) return { ready: false, error: s.error, failedKey: key }
      if (!s.ready) return { ready: false, error: null, failedKey: null }
    }
    return { ready: true, error: null, failedKey: null }
  }
  const [state, setState] = useState<KeysGateState>(compute)

  useEffect(() => {
    let alive = true
    const list = sig ? sig.split('|') : []
    const sync = () => {
      if (alive) setState(compute())
    }
    const unsubs = list.map((k) => storage.subscribeKey(k, sync))
    sync()
    void Promise.all(list.map((k) => storage.ensureLoaded(k))).then(sync)
    return () => {
      alive = false
      unsubs.forEach((u) => u())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, sig])

  return state
}

/** Saúde global da persistência: fase do indicador, chaves pendentes e falhas. */
export function useStorageHealth(): StorageHealth {
  const storage = useStorage()
  return useSyncExternalStore(
    (cb) => storage.subscribeHealth(cb),
    () => storage.getHealth(),
  )
}
