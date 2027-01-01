// Verificação de INTEGRIDADE no navegador real (Chromium headless, build de produção).
// Cobre os itens críticos da auditoria: estado compartilhado Files ↔ Terminal,
// fechamento com alteração pendente, persistência após recarregar, falha de
// gravação visível + repetição, dado corrompido (gate) + redefinição, backup
// exportar/importar e isolamento entre usuários. Rode com `vite preview` ativo.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire('/opt/vm/preinstall/npm-global/lib/node_modules/playwright/package.json')
const { chromium } = require('playwright')

const BASE = 'http://127.0.0.1:4173/'
const SHOTS = new URL('./shots/', import.meta.url).pathname
fs.mkdirSync(SHOTS, { recursive: true })

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const errors = []
const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'pt-BR', acceptDownloads: true })
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`)
})
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`))

const pill = () => page.locator('.nx-save-pill')
const pillText = async () => ((await pill().locator('.lbl').textContent()) ?? '').trim()
async function waitPill(text, timeout = 5000) {
  await page.waitForFunction(
    (t) => {
      const el = document.querySelector('.nx-save-pill .lbl')
      return el && el.textContent && el.textContent.trim() === t
    },
    text,
    { timeout },
  )
}
async function shot(name) {
  await page.screenshot({ path: path.join(SHOTS, name) })
}

const win = (title) => page.locator('.nx-win').filter({ has: page.locator('.nx-win-titlebar .t', { hasText: title }) }).first()

async function openApp(menuName, title) {
  const before = await page.locator('.nx-win').count()
  await page.locator('.nx-tb-start').click()
  await page.waitForSelector('.nx-startmenu', { timeout: 4000 })
  await page.locator('.nx-start-app').filter({ hasText: menuName }).first().click()
  if ((await page.locator('.nx-win').count()) === before) {
    // já estava aberto: só trouxe para frente
    await page.waitForTimeout(200)
  }
  await win(title).waitFor({ state: 'visible', timeout: 8000 })
  await page.waitForTimeout(350)
}

async function focusWin(title) {
  // Traz a janela para frente pelo botão dela na barra de tarefas (mesmo gesto
  // do usuário; o índice dos itens segue a ordem de criação das janelas).
  const titles = await page.locator('.nx-win .nx-win-titlebar .t').allTextContents()
  const idx = titles.findIndex((t) => t.includes(title))
  if (idx < 0) throw new Error('janela não encontrada para foco: ' + title)
  const item = page.locator('.nx-tb-item').nth(idx)
  const active = await item.evaluate((el) => el.classList.contains('active'))
  if (!active) {
    await item.click()
    await page.waitForTimeout(200)
  }
}

async function closeWin(title) {
  await win(title)
    .locator('.nx-win-ctl .close')
    .evaluate((b) => b.click())
  await page.waitForTimeout(250)
}

async function loginLocal(name) {
  await page.waitForSelector('.nx-desktop, input[placeholder="Visitante"]', { timeout: 12000 })
  if ((await page.locator('.nx-desktop').count()) === 0) {
    await page.fill('input[placeholder="Visitante"]', name)
    await page.getByRole('button', { name: /Entrar como visitante/i }).click()
    await page.waitForSelector('.nx-desktop', { timeout: 8000 })
  }
  await page.waitForTimeout(350)
  // session restore: se entrou com outro perfil, garante o perfil desejado
  const who = await page.locator('.nx-tb-right').count()
  if (!who) throw new Error('desktop não carregou')
}

async function logout() {
  await page.locator('.nx-tb-right button[title="Sair da conta"]').click()
  await page.waitForSelector('input[placeholder="Visitante"]', { timeout: 8000 })
  await page.waitForTimeout(200)
}

async function logoutIfDesktop() {
  if ((await page.locator('.nx-desktop').count()) > 0) await logout()
}

const fsItemNames = async (title) =>
  win(title)
    .locator('.nx-fs-grid .nm')
    .allTextContents()

const openFileInEditor = async (title, fileName) => {
  await focusWin(title)
  await win(title)
    .locator(`.nx-fs-item[title="${fileName}"]`)
    .evaluate((el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await win(title).locator('.nx-fs-editor textarea').waitFor({ state: 'visible', timeout: 4000 })
}

try {
  // ---------- 1. login local ----------
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[placeholder="Visitante"]', { timeout: 12000 })
  await page.fill('input[placeholder="Visitante"]', 'Integridade')
  await page.getByRole('button', { name: /Entrar como visitante/i }).click()
  await page.waitForSelector('.nx-desktop', { timeout: 8000 })
  await page.waitForTimeout(400)
  check('Login local entra na área de trabalho (sem config Firebase = modo local)', (await page.locator('.nx-desktop').count()) === 1)
  check('Indicador de salvamento visível na barra de tarefas', (await pill().count()) === 1)
  await waitPill('Salvo', 6000)
  check('Indicador confirma "Salvo" em repouso', (await pillText()) === 'Salvo')
  await shot('integrity-01-saved.png')

  // ---------- 2. Files ↔ Terminal (estado compartilhado ao vivo) ----------
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const beforeNames = await fsItemNames('NEXUS Files')
  check('Files abre com conteúdo inicial (semente)', beforeNames.includes('boas-vindas.txt'), beforeNames.join(', '))

  await openApp('Terminal', 'NEXUS Terminal')
  const term = win('NEXUS Terminal').locator('.nx-term input')
  await term.waitFor({ state: 'visible', timeout: 5000 })
  await term.fill('mkdir Projetos')
  await term.press('Enter')
  await page.waitForFunction(
    () => {
      const wins = [...document.querySelectorAll('.nx-win')]
      const files = wins.find((w) => w.querySelector('.nx-win-titlebar .t')?.textContent?.includes('NEXUS Files'))
      return files && [...files.querySelectorAll('.nx-fs-grid .nm')].some((n) => n.textContent === 'Projetos')
    },
    null,
    { timeout: 4000 },
  )
  check('mkdir no Terminal aparece imediatamente no Files aberto', true)
  await shot('integrity-02-sharing.png')

  await focusWin('NEXUS Files')
  await win('NEXUS Files').getByRole('button', { name: /Nova pasta/i }).click()
  await page.waitForTimeout(150)
  await term.fill('ls')
  await term.press('Enter')
  await page.waitForFunction(
    () => {
      const wins = [...document.querySelectorAll('.nx-win')]
      const t = wins.find((w) => w.querySelector('.nx-win-titlebar .t')?.textContent?.includes('NEXUS Terminal'))
      return t && t.querySelector('.nx-term-out')?.textContent?.includes('Nova pasta/')
    },
    null,
    { timeout: 4000 },
  )
  check('Pasta criada no Files aparece no ls do Terminal', true)
  await closeWin('NEXUS Terminal')

  // ---------- 3. Fechar janela com alteração pendente NÃO perde o rascunho ----------
  await openFileInEditor('NEXUS Files', 'boas-vindas.txt')
  const ta = win('NEXUS Files').locator('.nx-fs-editor textarea')
  const original = await ta.inputValue()
  const MARK = 'MARCADOR-FECHAMENTO-RAPIDO'
  await ta.fill(`${original}\n${MARK}`)
  await win('NEXUS Files').locator('.nx-badge-dirty').waitFor({ state: 'visible', timeout: 3000 })
  check('Editor sinaliza "alterações não salvas" ao digitar', true)
  await shot('integrity-03-editor-dirty.png')
  // fecha a janela IMEDIATAMENTE, sem clicar em Salvar
  await closeWin('NEXUS Files')
  await waitPill('Salvo', 5000)
  const persistedAfterClose = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.endsWith(':fs.nodes'))
    return k ? localStorage.getItem(k) : ''
  })
  check(
    'Fechar janela logo após editar grava o rascunho no armazenamento (flush pós-desmontagem)',
    persistedAfterClose.includes(MARK),
  )

  await openApp('Files', 'NEXUS Files')
  await openFileInEditor('NEXUS Files', 'boas-vindas.txt')
  const reopened = await win('NEXUS Files').locator('.nx-fs-editor textarea').inputValue()
  check('Ao reabrir o arquivo, o texto editado antes de fechar está lá', reopened.includes(MARK))

  // ---------- 4. Confirmação de salvamento (Ctrl+S) ----------
  const ta2 = win('NEXUS Files').locator('.nx-fs-editor textarea')
  await ta2.fill(`${reopened}\nSEGUNDO-MARCADOR`)
  await ta2.press('Control+s')
  await page.locator('.nx-toast .tt', { hasText: 'Arquivo salvo' }).first().waitFor({ state: 'visible', timeout: 5000 })
  check('Ctrl+S mostra confirmação "Arquivo salvo" após o armazenamento confirmar', true)
  await waitPill('Salvo', 5000)
  check('Indicador volta a "Salvo" após a gravação', (await pillText()) === 'Salvo')
  await win('NEXUS Files').getByRole('button', { name: /Voltar/i }).click()
  await page.waitForTimeout(200)
  // entra na pasta Projetos para gravar fs.cwd (será usado no teste de corrupção)
  await win('NEXUS Files')
    .locator('.nx-fs-item[title="Projetos"]')
    .evaluate((el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await page.waitForTimeout(500)
  await waitPill('Salvo', 5000)
  await closeWin('NEXUS Files')

  // ---------- 5. Recarregar a página ----------
  await page.reload({ waitUntil: 'domcontentloaded' })
  await loginLocal('Integridade')
  await waitPill('Salvo', 8000)
  check('Após recarregar, sessão local é restaurada e indicador fica "Salvo"', (await pillText()) === 'Salvo')
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-crumbs').waitFor({ state: 'visible', timeout: 5000 })
  await page.waitForTimeout(300)
  const crumb = (await win('NEXUS Files').locator('.nx-crumbs').innerText()).replace(/\s+/g, ' ')
  check('Após recarregar, a pasta atual (fs.cwd = Projetos) foi preservada', /Projetos/.test(crumb), crumb)
  // volta à raiz
  await win('NEXUS Files').locator('.nx-crumbs button').first().click()
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const afterReload = await fsItemNames('NEXUS Files')
  check('Após recarregar, a pasta Projetos continua no Files', afterReload.includes('Projetos'), afterReload.join(', '))
  await openFileInEditor('NEXUS Files', 'boas-vindas.txt')
  const afterReloadContent = await win('NEXUS Files').locator('.nx-fs-editor textarea').inputValue()
  check(
    'Após recarregar, o conteúdo salvo (Ctrl+S) do arquivo foi preservado',
    afterReloadContent.includes(MARK) && afterReloadContent.includes('SEGUNDO-MARCADOR'),
  )
  await win('NEXUS Files').getByRole('button', { name: /Voltar/i }).click()
  await page.waitForTimeout(200)
  await closeWin('NEXUS Files')

  // ---------- 6. Falha de gravação visível + nova tentativa ----------
  const keyNames = await page.evaluate(() => ({
    nodes: Object.keys(localStorage).find((x) => x.endsWith(':fs.nodes')),
    cwd: Object.keys(localStorage).find((x) => x.endsWith(':fs.cwd')),
  }))
  check('Chaves persistidas seguem namespace por usuário (nexus.v1:<uid>:*)', Boolean(keyNames.nodes && keyNames.cwd), JSON.stringify(keyNames))

  await page.evaluate(() => {
    const orig = Storage.prototype.setItem
    window.__origSetItem = orig
    Storage.prototype.setItem = function (k, v) {
      if (String(k).endsWith(':fs.nodes')) {
        throw new DOMException('Cota simulada para teste', 'QuotaExceededError')
      }
      return orig.call(this, k, v)
    }
  })
  await openApp('Terminal', 'NEXUS Terminal')
  const term2 = win('NEXUS Terminal').locator('.nx-term input')
  await term2.fill('mkdir Falha')
  await term2.press('Enter')
  await waitPill('Não salvo', 6000)
  check('Falha de gravação (cota) muda o indicador para "Não salvo"', (await pillText()) === 'Não salvo')
  await page.locator('.nx-toast .tt', { hasText: /Falha ao salvar/i }).first().waitFor({ state: 'visible', timeout: 4000 })
  check('Aviso (toast) de falha ao salvar é exibido', true)
  const persistedWhileFailed = await page.evaluate((k) => localStorage.getItem(k), keyNames.nodes)
  check('Nada foi confirmado no armazenamento enquanto falha', !persistedWhileFailed.includes('Falha'))
  await shot('integrity-04-save-error.png')

  await pill().click()
  await page.locator('.nx-save-panel').waitFor({ state: 'visible', timeout: 3000 })
  const panelText = await page.locator('.nx-save-panel').innerText()
  check('Painel de detalhes mostra o conjunto e a causa da falha', /Arquivos — gravação/.test(panelText) && /armazenamento está cheio/i.test(panelText), panelText.replace(/\s+/g, ' ').slice(0, 140))
  await shot('integrity-05-save-panel.png')
  await page.evaluate(() => {
    Storage.prototype.setItem = window.__origSetItem
  })
  await page.locator('.nx-save-panel').getByRole('button', { name: /Tentar novamente/i }).click()
  await waitPill('Salvo', 6000)
  check('Após "Tentar novamente" o indicador confirma "Salvo"', (await pillText()) === 'Salvo')
  const persistedAfterRetry = await page.evaluate((k) => localStorage.getItem(k), keyNames.nodes)
  check('Nova tentativa grava de fato a alteração pendente (contém "Falha")', persistedAfterRetry.includes('Falha'))
  await page.locator('.nx-save-panel').getByRole('button', { name: /Fechar/i }).click()
  await page.waitForTimeout(200)
  await closeWin('NEXUS Terminal')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await loginLocal('Integridade')
  await waitPill('Salvo', 8000)
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const afterRetryReload = await fsItemNames('NEXUS Files')
  check('Após recarregar, a pasta "Falha" (gravada na nova tentativa) existe', afterRetryReload.includes('Falha'), afterRetryReload.join(', '))

  // ---------- 7. Dado corrompido: gate de erro, redefinir e continuar ----------
  await page.evaluate((k) => localStorage.setItem(k, '{corrompido'), keyNames.cwd)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await loginLocal('Integridade')
  await page.waitForTimeout(300)
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-gate').waitFor({ state: 'visible', timeout: 5000 })
  const gateText = await win('NEXUS Files').locator('.nx-gate').innerText()
  check('Dado corrompido mostra erro visível em vez de sobrescrever em silêncio', /Não foi possível carregar seus dados/.test(gateText) && /fs\.cwd/.test(gateText) && /corrompidos/.test(gateText), gateText.replace(/\s+/g, ' ').slice(0, 160))
  await shot('integrity-06-gate-corrupt.png')
  page.once('dialog', (d) => d.accept())
  await win('NEXUS Files').getByRole('button', { name: /Redefinir este conjunto/i }).click()
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const afterReset = await fsItemNames('NEXUS Files')
  check('Redefinir apenas o conjunto corrompido restaura o Files sem perder os arquivos', afterReset.includes('Projetos') && afterReset.includes('Falha') && afterReset.includes('boas-vindas.txt'), afterReset.join(', '))
  await waitPill('Salvo', 6000)
  check('Indicador volta a "Salvo" após redefinir', (await pillText()) === 'Salvo')

  // ---------- 8. Backup: exportar (download real) e importar (upload real) ----------
  await closeWin('NEXUS Files')
  await openApp('Settings', 'NEXUS Settings')
  await win('NEXUS Settings').getByRole('button', { name: /Armazenamento/i }).click()
  await page.waitForTimeout(250)
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    win('NEXUS Settings').getByRole('button', { name: /Exportar backup/i }).click(),
  ])
  const dlPath = await download.path()
  const backup = JSON.parse(fs.readFileSync(dlPath, 'utf8'))
  const backupKeys = Object.keys(backup.data ?? {})
  check(
    'Exportar backup baixa JSON v2 com os conjuntos persistidos',
    backup.format === 'nexus-os-backup' && backup.version === 2 && backupKeys.includes('fs.nodes') && backupKeys.includes('terminal.history'),
    `keys=${backupKeys.join(',')} arquivo=${download.suggestedFilename()}`,
  )
  check('Backup contém os dados reais (Projetos e Falha)', JSON.stringify(backup.data['fs.nodes']).includes('Projetos') && JSON.stringify(backup.data['fs.nodes']).includes('Falha'))
  await shot('integrity-07-backup-export.png')
  await closeWin('NEXUS Settings')

  await openApp('Terminal', 'NEXUS Terminal')
  const term3 = win('NEXUS Terminal').locator('.nx-term input')
  await term3.fill('mkdir DepoisDoBackup')
  await term3.press('Enter')
  await page.waitForTimeout(500)
  await waitPill('Salvo', 5000)
  await closeWin('NEXUS Terminal')

  await openApp('Settings', 'NEXUS Settings')
  await win('NEXUS Settings').getByRole('button', { name: /Armazenamento/i }).click()
  await page.waitForTimeout(250)
  // a importação recarrega a página ~900 ms depois do toast
  const reloadPromise = page.waitForEvent('load', { timeout: 12000 })
  await win('NEXUS Settings').locator('input[type="file"]').setInputFiles(dlPath)
  await page.locator('.nx-toast .tt', { hasText: /restaurado/i }).first().waitFor({ state: 'visible', timeout: 6000 })
  const restoreToast = await page.locator('.nx-toast .tt', { hasText: /restaurado/i }).first().innerText()
  check('Importar backup mostra relatório de restauração', /conjunto\(s\) restaurado\(s\)/.test(restoreToast), restoreToast)
  await shot('integrity-08-backup-import.png')
  await reloadPromise
  await loginLocal('Integridade')
  await page.waitForTimeout(600)
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const afterImport = await fsItemNames('NEXUS Files')
  check(
    'Após importar, o estado do backup volta (Projetos sim, DepoisDoBackup não)',
    afterImport.includes('Projetos') && !afterImport.includes('DepoisDoBackup'),
    afterImport.join(', '),
  )
  await closeWin('NEXUS Files')

  // ---------- 9. Isolamento entre usuários ----------
  await logout()
  await page.fill('input[placeholder="Visitante"]', 'Outro Usuario')
  await page.getByRole('button', { name: /Entrar como visitante/i }).click()
  await page.waitForSelector('.nx-desktop', { timeout: 8000 })
  await page.waitForTimeout(400)
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const otherUser = await fsItemNames('NEXUS Files')
  check(
    'Outro usuário local NÃO vê os dados do primeiro (sem Projetos/Falha)',
    otherUser.includes('boas-vindas.txt') && !otherUser.includes('Projetos') && !otherUser.includes('Falha'),
    otherUser.join(', '),
  )
  await shot('integrity-09-isolation.png')
  await closeWin('NEXUS Files')
  await logout()
  await page.fill('input[placeholder="Visitante"]', 'Integridade')
  await page.getByRole('button', { name: /Entrar como visitante/i }).click()
  await page.waitForSelector('.nx-desktop', { timeout: 8000 })
  await page.waitForTimeout(400)
  await openApp('Files', 'NEXUS Files')
  await win('NEXUS Files').locator('.nx-fs-grid .nm').first().waitFor({ timeout: 5000 })
  const backToFirst = await fsItemNames('NEXUS Files')
  check('Ao voltar ao primeiro usuário, os dados dele continuam intactos', backToFirst.includes('Projetos') && backToFirst.includes('Falha'), backToFirst.join(', '))
  await closeWin('NEXUS Files')
} catch (e) {
  check('Execução do roteiro de integridade sem exceções', false, String(e && e.message ? e.message : e).slice(0, 300))
  try {
    await shot('integrity-ERROR.png')
  } catch {
    /* ignore */
  }
}

await ctx.close()
await browser.close()

const realErrors = errors.filter((e) => !/Quota simulada|QuotaExceeded|Failed to load resource.*firebase-config|firebase-config\.json|404/.test(e))
check('Sem erros inesperados de página/console durante o roteiro', realErrors.length === 0, realErrors.slice(0, 4).join(' | '))

const passed = results.filter((r) => r.ok).length
console.log(`\nResumo: ${passed}/${results.length} verificações passaram`)
fs.writeFileSync(new URL('./integrity-report.json', import.meta.url).pathname, JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results, consoleErrors: errors }, null, 2))
process.exit(passed === results.length ? 0 : 1)
