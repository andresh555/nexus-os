import { createContext, useContext } from 'react'
import type { StorageService } from './service'

export const StorageContext = createContext<StorageService | null>(null)

export function useStorage(): StorageService {
  const s = useContext(StorageContext)
  if (!s) throw new Error('useStorage chamado fora do StorageProvider')
  return s
}
