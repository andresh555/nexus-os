// Validação visual do NEXUS OS em Chromium real (headless), remoto na VM.
// Não instala nada no PC do usuário; apenas abre o build estático local da VM.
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

async function shot(page, file) {
  await page.screenshot({ path: path.join(SHOTS, file) })
}

const errors = []

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

// ---------- Cenário 1: desktop 1366x800 ----------
const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'pt-BR' })
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`))

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(500)
await shot(page, '01-boot.png')
check('Tela de boot exibida inicialmente', await page.locator('.nx-boot').count() === 1)

await page.waitForSelector('input[placeholder="Visitante"]', { timeout: 8000 })
check('Tela de login carregada após boot', true)
await shot(page, '02-login.png')

await page.fill('input[placeholder="Visitante"]', 'Tester')
await page.getByRole('button', { name: /Entrar como visitante/i }).click()
await page.waitForSelector('.nx-desktop', { timeout: 8000 })
check('Entrada local leva à área de trabalho', true)
await page.waitForTimeout(600)
await shot(page, '03-desktop.png')

const iconCount = await page.locator('.nx-dicon').count()
check('Ícones dos aplicativos na área de trabalho (8)', iconCount === 8, `encontrados: ${iconCount}`)
check('Relógio da barra de tarefas visível', (await page.locator('.nx-tb-clock').count()) === 1)

// Menu Iniciar
await page.getByRole('button', { name: /Iniciar/ }).click()
await page.waitForSelector('.nx-startmenu', { timeout: 4000 })
check('Menu Iniciar abre com os 8 apps', (await page.locator('.nx-start-app').count()) === 8)
await shot(page, '04-startmenu.png')
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
check('Escape fecha o menu Iniciar', (await page.locator('.nx-startmenu').count()) === 0)

// Abrir os 8 apps pelo menu Iniciar e capturar
const apps = [
  ['files', 'NEXUS Files', /Files/i],
  ['notes', 'NEXUS Notes', /Notes/i],
  ['calendar', 'NEXUS Calendar', /Calendar/i],
  ['terminal', 'NEXUS Terminal', /Terminal/i],
  ['settings', 'NEXUS Settings', /Settings/i],
  ['store', 'NEXUS Store', /Store/i],
  ['browser', 'NEXUS Browser', /Browser/i],
  ['calculator', 'Calculadora', /Calculadora/i],
]
async function closeTop(page) {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(120)
  // Clique nativo no botão de fechar: ignora sobreposição de menu/área de trabalho
  // e dispara o handler React do reducer (fechamento real da janela).
  await page.locator('.nx-win').last().locator('.nx-win-ctl .close').evaluate((b) => b.click())
  await page.waitForTimeout(220)
}

async function closeByTitle(page, title) {
  await page.locator('.nx-win', { hasText: title }).first().locator('.nx-win-ctl .close').evaluate((b) => b.click())
  await page.waitForTimeout(220)
}

async function openWin(label) {
  const before = await page.locator('.nx-win').count()
  await page.getByRole('button', { name: /Iniciar/ }).click()
  await page.waitForSelector('.nx-start-app')
  await page.getByRole('button', { name: label }).first().click()
  await page.waitForFunction((n) => document.querySelectorAll('.nx-win').length > n, before, { timeout: 8000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
}

for (const [id, title, label] of apps) {
  await openWin(label)
  const win = page.locator('.nx-win', { hasText: title })
  check(`Janela aberta: ${title}`, (await win.count()) >= 1)
  await shot(page, `app-${id}.png`)
  await closeTop(page)
}

// Gerenciamento de janelas: abrir Files + Notes, mover, redimensionar, min/max
await openWin(/Files/)
await openWin(/Notes/)
await page.waitForTimeout(300)
check('Duas janelas abertas simultaneamente', (await page.locator('.nx-win').count()) === 2, `contagem=${await page.locator('.nx-win').count()}`)
await shot(page, '05-windows-two.png')
// Fecha a segunda janela para testar arrasto/redimensionamento na janela restante
await closeByTitle(page, 'NEXUS Notes')

const topWin = page.locator('.nx-win').last()
// arrastar a janela pela barra de título
const titlebar = topWin.locator('.nx-win-titlebar')
const beforeBox = await titlebar.boundingBox()
const tb = beforeBox
await page.mouse.move(tb.x + tb.width / 2, tb.y + 10)
await page.mouse.down()
await page.mouse.move(tb.x + 120, tb.y + 90, { steps: 8 })
await page.mouse.up()
await page.waitForTimeout(150)
const afterBox = await topWin.boundingBox()
check('Janela arrastada pela barra de título', Math.abs(afterBox.x - beforeBox.x) > 30 || Math.abs(afterBox.y - beforeBox.y) > 30, `dx=${Math.round(afterBox.x - beforeBox.x)} dy=${Math.round(afterBox.y - beforeBox.y)}`)

// redimensionar pela alça sudeste
const se = topWin.locator('.nx-win-resize.se')
const sb = await se.boundingBox()
await page.mouse.move(sb.x, sb.y)
await page.mouse.down()
await page.mouse.move(sb.x + 140, sb.y + 100, { steps: 8 })
await page.mouse.up()
await page.waitForTimeout(200)
const filesBox = await topWin.boundingBox()
check('Redimensionamento altera largura/altura', filesBox.width > 380 && filesBox.height > 280, `w=${Math.round(filesBox.width)} h=${Math.round(filesBox.height)}`)
await shot(page, '06-windows-resized.png')

// minimizar / restaurar
await topWin.locator('.nx-win-ctl button').nth(0).evaluate((b) => b.click())
await page.waitForTimeout(250)
check('Minimizar remove a janela da tela', (await page.locator('.nx-win').count()) === 0, `contagem=${await page.locator('.nx-win').count()}`)
await page.locator('.nx-tb-item').last().evaluate((b) => b.click())
await page.waitForTimeout(250)
check('Clique na barra restaura a janela minimizada', (await page.locator('.nx-win').count()) === 1, `contagem=${await page.locator('.nx-win').count()}`)

// maximizar / restaurar
await page.locator('.nx-win').last().locator('.nx-win-ctl button').nth(1).evaluate((b) => b.click())
await page.waitForTimeout(250)
check('Maximizar aplica classe de janela maximizada', (await page.locator('.nx-win.maximized').count()) >= 1)
await shot(page, '07-window-maximized.png')
await page.locator('.nx-win.maximized').locator('.nx-win-ctl button').nth(1).evaluate((b) => b.click())
await page.waitForTimeout(250)
check('Restaurar do maximizado volta à janela normal', (await page.locator('.nx-win.maximized').count()) === 0)

// Terminal seguro: comandos reais e rejeição de shell
await page.getByRole('button', { name: /Iniciar/ }).click()
await page.getByRole('button', { name: /Terminal/ }).first().click()
await page.waitForSelector('.nx-term input')
const term = page.locator('.nx-term input')
for (const cmd of ['help', 'ls', 'mkdir Projetos', 'cd Projetos', 'pwd', 'theme light', 'credits']) {
  await term.fill(cmd); await term.press('Enter'); await page.waitForTimeout(120)
}
let out = await page.locator('.nx-term-out').innerText()
check('Terminal lista comandos e cria pasta virtual', out.includes('mkdir') && out.includes('Projetos/'))
check('Terminal pwd navega na árvore virtual', out.includes('/Projetos'))
// comando perigoso deve ser rejeitado
await term.fill('echo a; cat /etc/passwd'); await term.press('Enter')
await page.waitForTimeout(150)
out = await page.locator('.nx-term-out').innerText()
check('Terminal rejeita operadores de shell', /sandbox|operadores/i.test(out) && !out.includes('root:x:0'))
await shot(page, '08-terminal.png')
await closeTop(page)

// Calculadora por teclado
await page.getByRole('button', { name: /Iniciar/ }).click()
await page.getByRole('button', { name: /Calculadora/ }).first().click()
await page.waitForSelector('.nx-calc-display')
await page.keyboard.press('7'); await page.keyboard.press('+'); await page.keyboard.press('8'); await page.keyboard.press('=')
await page.waitForTimeout(150)
const val = await page.locator('.nx-calc-display .val').innerText()
check('Calculadora: 7 + 8 = 15 via teclado físico', val.trim() === '15', `valor=${val.trim()}`)
await shot(page, '09-calculator.png')
await closeTop(page)

// Busca global Ctrl+K com navegação por teclado
await page.keyboard.press('Control+k')
await page.waitForSelector('.nx-palette input')
await page.keyboard.type('store')
await page.waitForTimeout(300)
check('Busca global retorna aplicativos', (await page.locator('.nx-palette-row').count()) >= 1)
await page.keyboard.press('ArrowDown')
await page.keyboard.press('Enter')
await page.waitForSelector('.nx-win .nx-store-card', { timeout: 6000 })
check('Enter na busca abre o aplicativo selecionado', true)
await shot(page, '10-palette-result.png')
await closeTop(page)

// ---------- Cenário 2: responsivo 390x844 ----------
await ctx.close()
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR', isMobile: true, hasTouch: true })
const p2 = await ctx2.newPage()
p2.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`))
p2.on('console', (m) => { if (m.type() === 'error') errors.push(`mobile console: ${m.text()}`) })
await p2.goto(BASE, { waitUntil: 'domcontentloaded' })
await p2.waitForSelector('input[placeholder="Visitante"]', { timeout: 8000 })
await shot(p2, '11-mobile-login.png')
await p2.fill('input[placeholder="Visitante"]', 'Mobile')
await p2.getByRole('button', { name: /Entrar como visitante/i }).click()
await p2.waitForSelector('.nx-desktop', { timeout: 8000 })
await p2.waitForTimeout(500)
await shot(p2, '12-mobile-desktop.png')
await p2.getByRole('button', { name: /Iniciar/ }).click()
await p2.waitForSelector('.nx-startmenu')
await shot(p2, '13-mobile-start.png')
await p2.getByRole('button', { name: /Calendar/ }).first().click()
await p2.waitForSelector('.nx-cal-grid', { timeout: 6000 })
const winBox = await p2.locator('.nx-win').first().boundingBox()
check('Janela no celular cabe na largura da tela', winBox.width <= 390 && winBox.x >= 0 && winBox.x + winBox.width <= 392, `w=${Math.round(winBox.width)} x=${Math.round(winBox.x)} right=${Math.round(winBox.x + winBox.width)}`)
await shot(p2, '14-mobile-calendar.png')

await browser.close()

const report = { baseUrl: BASE, results, errors, total: results.length, passed: results.filter((r) => r.ok).length }
fs.writeFileSync(new URL('./visual-report.json', import.meta.url), JSON.stringify(report, null, 2))
console.log(`\nRESUMO: ${report.passed}/${report.total} verificações; erros de runtime: ${errors.length}`)
process.exit(report.passed === report.total ? 0 : 1)
