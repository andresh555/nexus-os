/**
 * Nome do app Firebase compartilhado entre Auth e Firestore.
 * Reutilizar o mesmo app evita o erro "duplicate-app" quando a sessão é
 * recriada (novo login, atualização de perfil, StrictMode em desenvolvimento).
 */
export const FIREBASE_APP_NAME = 'nexus-os'
