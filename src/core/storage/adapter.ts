/**
 * Contrato comum dos adaptadores de persistência do NEXUS OS.
 * O modo local usa localStorage; o modo nuvem usa Cloud Firestore.
 * Ambos expõem a mesma interface para os aplicativos.
 *
 * Convenção de erros: falhas são rejeitadas com StorageError (ver errors.ts).
 * Em particular, `get` rejeita com código 'corrupt' quando existe conteúdo
 * gravado que não pôde ser lido — nunca devolve null fingindo "vazio".
 */
export interface StorageAdapter {
  readonly kind: 'local' | 'firebase'
  readonly label: string
  init(): Promise<void>
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T): Promise<void>
  remove(key: string): Promise<void>
  listKeys(prefix: string): Promise<string[]>
  /**
   * Opcional: observa alterações feitas por OUTRA instância (outra aba).
   * `cb` recebe o novo valor ou null se a chave foi removida.
   */
  watch?(key: string, cb: (value: unknown) => void): () => void
}
