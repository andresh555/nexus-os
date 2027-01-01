// Verifica no navegador real que, quando `dist/firebase-config.json` existe
// (gerado a partir de Secrets no deploy), o app abre em MODO NUVEM (login
// e-mail/senha) — e que uma tentativa de login com projeto inexistente falha
// de forma visível, sem travar. Não substitui teste com projeto Firebase real.
// Uso: (build com config) vite preview ativo → node qa/cloud-mode-check.mjs
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire('/opt/vm/preinstall/npm-global/lib/node_modules/playwright/package.json')
const { chromium } = require('playwright')

const BASE = 'http://127.0.0.1:4173/'
const SHOTS = new URL('./shots/', import.meta.url).pathname
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const cfgPath = new URL('../dist/firebase-config.json', import.meta.url).pathname
if (!fs.existsSync(cfgPath)) {
  console.error('dist/firebase-config.json ausente: rode o build com os Secrets FIREBASE_* antes.')
  process.exit(2)
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'pt-BR' })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.nx-login', { timeout: 12000 })
await page.waitForTimeout(400)

const hasEmail = (await page.locator('.nx-login input[type="email"]').count()) === 1
const hasPass = (await page.locator('.nx-login input[type="password"]').count()) === 1
const hasLocal = (await page.getByRole('button', { name: /Entrar como visitante/i }).count()) > 0
check('Config gerada da Secrets coloca o app em modo nuvem (login e-mail + senha)', hasEmail && hasPass && !hasLocal)
const title = await page.locator('.nx-login').innerText()
check('Tela de login em nuvem não exibe o aviso de modo local', !/Modo local: sem configuração de nuvem/i.test(title))
await page.screenshot({ path: SHOTS + 'integrity-10-cloud-login.png' })

// tenta entrar com um projeto inexistente: deve mostrar erro e continuar na tela de login
await page.fill('.nx-login input[type="email"]', 'teste@example.com')
await page.fill('.nx-login input[type="password"]', 'senha123')
await page.locator('.nx-login button[type="submit"], .nx-login .nx-btn-primary').first().click()
await page.locator('.nx-login-error').waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined)
const err = (await page.locator('.nx-login-error').count()) ? await page.locator('.nx-login-error').innerText() : ''
check('Falha de autenticação no projeto inexistente é mostrada ao usuário (sem travar)', err.length > 0, err.slice(0, 120))
check('Permanece na tela de login após falha', (await page.locator('.nx-login').count()) === 1)
await page.screenshot({ path: SHOTS + 'integrity-11-cloud-login-error.png' })

await ctx.close()
await browser.close()
const passed = results.filter((r) => r.ok).length
console.log(`\nResumo: ${passed}/${results.length} verificações passaram (pageerrors: ${errors.length})`)
fs.writeFileSync(new URL('./cloud-mode-report.json', import.meta.url).pathname, JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results, pageErrors: errors.slice(0, 5) }, null, 2))
process.exit(passed === results.length ? 0 : 1)
