/**
 * Erros tipados da camada de persistência.
 * Toda falha (local ou nuvem) é traduzida para um StorageError com mensagem
 * compreensível; nada é descartado em silêncio.
 */
export type StorageErrorCode =
  | 'corrupt' // dados gravados não puderam ser interpretados
  | 'quota' // armazenamento cheio (localStorage ou cota do Firestore)
  | 'unavailable' // armazenamento bloqueado/indisponível neste navegador
  | 'denied' // regras do Firestore recusaram a operação
  | 'offline' // sem rede / serviço temporariamente indisponível
  | 'too-large' // valor maior que o limite de um documento
  | 'invalid' // valor inválido para a chave (ex.: backup incompatível)
  | 'not-ready' // tentativa de gravar antes de os dados serem carregados
  | 'unknown'

export class StorageError extends Error {
  readonly code: StorageErrorCode
  override readonly cause?: unknown

  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message)
    this.name = 'StorageError'
    this.code = code
    this.cause = cause
  }
}

export function isStorageError(e: unknown): e is StorageError {
  return e instanceof StorageError
}

/** Traduz erros do navegador / Firestore / localStorage para StorageError. */
export function toStorageError(e: unknown, fallbackMessage = 'Não foi possível concluir a operação de armazenamento.'): StorageError {
  if (isStorageError(e)) return e
  const err = (e ?? {}) as { name?: string; code?: string; message?: string }
  const name = err.name ?? ''
  const code = String(err.code ?? '')

  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(code)) {
    return new StorageError(
      'quota',
      'O armazenamento está cheio. Exclua arquivos grandes ou exporte um backup e apague dados para continuar.',
      e,
    )
  }
  if (code === 'permission-denied' || code === 'unauthenticated') {
    return new StorageError(
      'denied',
      'A conta não tem permissão para ler ou gravar estes dados. Verifique se as regras do Firestore foram publicadas.',
      e,
    )
  }
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'network-request-failed' || code === 'auth/network-request-failed') {
    return new StorageError(
      'offline',
      'Sem conexão com a nuvem. Os dados continuam abertos aqui; tente novamente quando a rede voltar.',
      e,
    )
  }
  if (code === 'invalid-argument' || code === 'out-of-range' || code === 'resource-exhausted') {
    return new StorageError(
      'too-large',
      'O conteúdo excede o limite permitido pela nuvem (1 MiB por documento). Reduza o arquivo ou use o modo local.',
      e,
    )
  }
  if (name === 'SecurityError' || name === 'InvalidStateError') {
    return new StorageError(
      'unavailable',
      'O armazenamento local está bloqueado neste navegador (modo privado ou cookies desativados).',
      e,
    )
  }
  if (name === 'DataCloneError' || name === 'TypeError') {
    return new StorageError('invalid', 'O valor não pôde ser convertido para armazenamento (dados inválidos).', e)
  }
  return new StorageError('unknown', err.message ? `Falha de armazenamento: ${err.message}` : fallbackMessage, e)
}
