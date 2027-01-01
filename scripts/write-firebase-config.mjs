#!/usr/bin/env node
/**
 * Gera public/firebase-config.json durante o build (GitHub Actions) a partir
 * de Secrets/Variables do repositório.
 *
 * Importante: os valores abaixo são a CONFIGURAÇÃO PÚBLICA do app web Firebase
 * (apiKey do cliente, authDomain, projectId, appId...). Eles não são segredos
 * administrativos: ficam no bundle de qualquer app Firebase e a proteção real
 * vem do Firebase Auth + regras do Firestore. Nenhuma chave privada, service
 * account ou token do GitHub é usada aqui — e nada disso vai para o repositório.
 *
 * Sem os Secrets obrigatórios o script NÃO falha: remove qualquer config e o
 * site é publicado em MODO LOCAL (visitante), continuando 100% funcional.
 *
 * Uso local:   node scripts/write-firebase-config.mjs
 * CI estrito:  FIREBASE_CONFIG_REQUIRED=1 node scripts/write-firebase-config.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outFile = path.join(root, 'public', 'firebase-config.json')

/** campo do firebaseConfig → variável de ambiente (Secrets do GitHub). */
const FIELDS = [
  ['apiKey', 'FIREBASE_API_KEY', true],
  ['authDomain', 'FIREBASE_AUTH_DOMAIN', true],
  ['projectId', 'FIREBASE_PROJECT_ID', true],
  ['appId', 'FIREBASE_APP_ID', true],
  ['storageBucket', 'FIREBASE_STORAGE_BUCKET', false],
  ['messagingSenderId', 'FIREBASE_MESSAGING_SENDER_ID', false],
  ['measurementId', 'FIREBASE_MEASUREMENT_ID', false],
]

const config = {}
const missing = []
for (const [field, envName, required] of FIELDS) {
  const value = (process.env[envName] ?? '').trim()
  if (value) config[field] = value
  else if (required) missing.push(envName)
}

if (missing.length > 0) {
  if (fs.existsSync(outFile)) fs.rmSync(outFile)
  const msg = `[firebase-config] Secrets ausentes: ${missing.join(', ')}. Build seguirá em MODO LOCAL.`
  if (process.env.FIREBASE_CONFIG_REQUIRED === '1') {
    console.error(msg.replace('Build seguirá em MODO LOCAL.', 'Marcados como obrigatórios (FIREBASE_CONFIG_REQUIRED=1).'))
    process.exit(1)
  }
  console.log(msg)
  process.exit(0)
}

// Sanidade mínima: projectId do Firebase nunca contém espaços ou barras.
if (!/^[a-z0-9-]+$/i.test(config.projectId)) {
  console.error('[firebase-config] FIREBASE_PROJECT_ID inválido.')
  process.exit(1)
}

fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(config, null, 2) + '\n', { mode: 0o644 })
console.log('[firebase-config] public/firebase-config.json gerado a partir dos Secrets (config pública do cliente).')
