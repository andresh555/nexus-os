# Relatório de testes — NEXUS OS 1.2.0

Este documento traz primeiro a validação da **Estabilização 1.2.0** (pré-requisito da
Fase 3) e, mais abaixo, o histórico da Fase 2.

## Estabilização 1.2.0 — resultado consolidado

| Item | Resultado |
|---|---|
| Instalação limpa | `rm -rf node_modules` + `npm ci` com `NPM_CONFIG_REGISTRY=https://registry.npmjs.org/` (cache novo): **228 pacotes, exit 0** |
| Lockfile | 290/290 entradas `resolved` em `https://registry.npmjs.org` (0 em espelhos) |
| Typecheck (`tsc -b --noEmit`) | Sem erros |
| Testes unitários/componente/integração | **113 passaram / 0 falharam** em **16 arquivos** |
| Build de produção (`tsc -b && vite build`) | Sucesso; assets relativos `./assets/...`; aviso apenas de chunk > 500 kB (pré-existente) |
| Build com config Firebase gerada | Sucesso; `dist/firebase-config.json` presente; sem Secrets o arquivo não existe (modo local) |
| Navegador real — regressão (`qa/visual-check.mjs`) | **29/29**; 0 erros de runtime/console |
| Navegador real — integridade (`qa/integrity-check.mjs`) | **33/33**; 0 erros inesperados |
| Navegador real — modo nuvem com config (`qa/cloud-mode-check.mjs`) | **4/4** (login e-mail/senha aparece; falha de auth visível) |
| Relatórios máquina-readable | `qa/visual-report.json`, `qa/integrity-report.json`, `qa/cloud-mode-report.json` |
| Evidências visuais | `qa/shots/*.png` (29 da regressão + 11 de integridade) |

### Testes automatizados por arquivo (1.2.0)

| Arquivo | Testes | Foco |
|---|---:|---|
| `src/core/storage/service.integrity.test.ts` | 13 | Estado compartilhado por chave, debounce, gravações concorrentes serializadas, `close()` e `pagehide` com pendência, recarregamento (novo serviço), falha de cota visível + retry, `whenSaved`, falha de leitura bloqueia escrita, corrupção preservada + reset, evento externo entre abas, isolamento por UID |
| `src/core/usePersistedState.test.tsx` | 8 | Dois componentes lendo a mesma chave ao vivo, atualizações funcionais sequenciais, desmontar logo após editar e persistir, remontagem restaura, escrita recusada antes de carregar, `StorageGate` com erro + retry, `SaveIndicator` "Não salvo" → retry → "Salvo", fases de saúde |
| `src/core/storage/backup.test.ts` | 11 | Envelope v2, flush antes de exportar, corrompido fora com aviso, round-trip, semântica de substituição, assinatura atualizada em apps abertos, inválido rejeitado sem alteração, rollback em falha no meio, mapa legado e chaves perigosas ignoradas, serviços de UIDs diferentes isolados |
| `src/core/storage/firebase.adapter.test.ts` | 11 | App nomeado reutilizado, layout `data/{key}`, recusa > 900 KB, `permission-denied` → `denied`, `fs.nodes` ausente de `data/`, metadados sem conteúdo, arquivo pequeno = 1 parte, grande = 3 partes ≤ 400 mil caracteres, só arquivo alterado regravado, redução/remoção apaga partes extras, `listKeys`, `removeFs`, limite de 8 milhões, todos os caminhos sob `users/uid-1/`; fake valida paridade de caminho do SDK |
| `src/core/storage/schema.test.ts` | 11 | Validação/normalização por chave (fs: órfãos, ciclo, ids duplicados, raiz; agenda: data/hora inválida; settings) |
| `src/core/storage/fs-cloud.test.ts` | 10 | `splitContent`/`joinParts` (inclui surrogate pairs), `planFsWrite` (inalterado não regrava, redução apaga partes), `assembleFsNodes`, contagem de partes |
| `src/core/storage/local.adapter.test.ts` | 6 | Gravação/leitura, isolamento por UID, remoção, namespace, JSON corrompido (erro `corrupt` + original preservado), cota → `quota` |
| `src/core/storage/service.test.ts` | 3 | Backup/clearAll com o formato atual (fase 2) |
| `src/integration/sharing.test.tsx` | 1 | App completo (jsdom): login → abrir Files e Terminal → `mkdir` no Terminal aparece no Files; "Nova pasta" no Files aparece no `ls`; `rm` no Terminal remove do Files |
| `src/core/wm/reducer.test.ts` | 7 | Janelas (inalterado) |
| `src/apps/files/fs.service.test.ts` | 6 | Árvore virtual (inalterado + ids determinísticos) |
| `src/apps/terminal/commands.test.ts` | 15 | Whitelist do terminal (inalterado) |
| `src/apps/calendar/date.utils.test.ts` | 4 | Datas (inalterado) |
| `src/core/search/index.test.ts` | 3 | Busca (inalterado) |
| `src/apps/calculator/CalculatorApp.test.tsx` | 3 | Calculadora (inalterado) |
| `src/smoke/app.smoke.test.tsx` | 1 | Boot → login local → desktop → Terminal (inalterado) |

### Navegador real — `qa/integrity-check.mjs` (33 verificações)

Cenário único em Chromium headless contra `dist/` de produção (`vite preview` na VM):

| Grupo | O que foi provado |
|---|---|
| Indicador | Visível na barra; "Salvo" em repouso; confirmação após Ctrl+S ("Arquivo salvo" só depois do armazenamento confirmar) |
| Compartilhamento | `mkdir Projetos` no Terminal aparece na hora no Files aberto; pasta criada no Files aparece no `ls` do Terminal |
| Fechamento com pendência | Digitar no editor e **fechar a janela imediatamente** grava o rascunho; ao reabrir o arquivo o texto está lá |
| Recarregar | Sessão local restaurada; `Projetos`, `fs.cwd` (pasta atual) e conteúdo salvo preservados |
| Falha de gravação | `setItem` forçado a lançar `QuotaExceededError` → indicador "Não salvo", toast de falha, nada confirmado no armazenamento, painel com "Arquivos — gravação" e causa; após restaurar e "Tentar novamente" → "Salvo" e dado gravado; persiste após recarregar |
| Corrupção | `fs.cwd` sobrescrito com lixo → `StorageGate` "Não foi possível carregar seus dados" com nome da chave; "Redefinir este conjunto" restaura o Files sem perder `fs.nodes` |
| Backup | Exportar baixa `nexus-backup-AAAA-MM-DD.json` v2 com os conjuntos persistidos; criar `DepoisDoBackup`; importar o arquivo restaura o estado anterior (some `DepoisDoBackup`, voltam `Projetos`/`Falha`) e recarrega a página |
| Isolamento | Outro nome de visitante não vê `Projetos`/`Falha`; ao voltar ao primeiro usuário os dados dele estão intactos |

### Navegador real — `qa/cloud-mode-check.mjs` (4 verificações)

Com `dist/firebase-config.json` gerado por `scripts/write-firebase-config.mjs` a partir
de variáveis `FIREBASE_*` (projeto fictício): a tela de login passa a pedir e-mail e
senha (sem "Entrar como visitante" e sem aviso de modo local); tentativa de login
mostra erro de autenticação e permanece na tela de login. Sem a config, o login volta
a ser o modo local (provado pelos outros dois roteiros).

### Como reproduzir

```bash
rm -rf node_modules
NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ npm ci   # 228 pacotes, registro oficial
npm run typecheck
npm run test                                             # 113 testes / 16 arquivos
npm run build

# Navegador (na VM): servir dist/ e rodar os roteiros
npx vite preview --port 4173 --strictPort --host 127.0.0.1 &
node qa/visual-check.mjs
node qa/integrity-check.mjs

# Modo nuvem (config gerada, projeto fictício) e depois restaurar o dist local
FIREBASE_API_KEY=... FIREBASE_AUTH_DOMAIN=... FIREBASE_PROJECT_ID=... FIREBASE_APP_ID=... \
  node scripts/write-firebase-config.mjs && npm run build
node qa/cloud-mode-check.mjs
node scripts/write-firebase-config.mjs && npm run build   # sem Secrets → remove config
```

> Observação: a VM define `NPM_CONFIG_REGISTRY=https://registry.npmmirror.com` no
> ambiente global; por isso o teste de instalação limpa sobrescreve explicitamente a
> variável para o registro oficial. O `.npmrc` do projeto fixa
> `registry=https://registry.npmjs.org/` e `replace-registry-host=always` para
> qualquer ambiente que não tenha esse override.

---

# Histórico — Fase 2 (NEXUS OS 1.1.0)

## Ambiente de execução

- Build e testes remotos: Cloud VM Linux (Debian), Node.js v22.24.0, npm 10.9.9.
- Unitários/componentes: Vitest 5.1.2 + jsdom 31 + Testing Library 16.
- Visual: Chromium 146 headless real, dirigido por Playwright, contra `dist/` servido
  apenas na VM (`vite preview` em 127.0.0.1:4173).
- O PC do usuário não executou build, servidor, Docker nem banco local.

## Comandos executados

```bash
npm run typecheck   # tsc -b --noEmit — sem erros
npm run test        # Vitest: 47 testes, 0 falhas
npm run build       # tsc -b && vite build — sucesso, assets relativos ./assets/...
node qa/visual-check.mjs   # 29 verificações visuais em Chromium real
```

## Resultado consolidado

| Item | Resultado |
|---|---|
| Arquivos de teste unitário | **9** |
| Testes unitários | **47 passaram / 0 falharam** |
| Typecheck (`tsc -b`) | Sem erros |
| Build de produção | Sucesso (`dist/` gerado) |
| Verificações visuais Chromium | **29/29 passaram; 0 erros de console/runtime** |
| Erros de página (`pageerror`) e requisições falhas | Nenhum nas duas jornadas (desktop e móvel) |

## Detalhe por arquivo de teste

| Arquivo | Testes | Cobertura |
|---|---:|---|
| `src/core/storage/local.adapter.test.ts` | 5 | Gravação/leitura, isolamento por UID, remoção, namespace, JSON corrompido |
| `src/core/storage/service.test.ts` | 3 | Backup export/import com round-trip, `clearAll` isolado, entrada indefinida ignorada |
| `src/core/wm/reducer.test.ts` | 7 | Abrir/cascata, foco/z-order, minimizar/restaurar, maximizar com retorno, reuso, mínimo de tamanho, clamp x/y ≥ 0 |
| `src/apps/files/fs.service.test.ts` | 6 | Árvore inicial, nomes únicos, validação de nome, exclusão de subárvore, renomear, proteção contra ciclo |
| `src/apps/terminal/commands.test.ts` | 15 | Whitelist, rejeição de `; & | \` $ < > \\`, comandos `mkdir/ls/cd/pwd/touch/cat/rm/open/theme/wall/history/credits`, guarda de raiz, `cd` em arquivo, duplicatas, `rm` recursivo virtual |
| `src/apps/calendar/date.utils.test.ts` | 4 | Chave de data, matriz mensal (42 células), virada de ano, dia extraído |
| `src/core/search/index.test.ts` | 3 | Busca em apps, notas e arquivos |
| `src/apps/calculator/CalculatorApp.test.tsx` | 3 | Soma, multiplicação e divisão por zero (sem `eval`) |
| `src/smoke/app.smoke.test.tsx` | 1 | Boot → login local → desktop → abrir Terminal pelo menu Iniciar |

## Teste visual em navegador real (Chromium)

Evidências em `qa/shots/`; relatório máquina-readable em `qa/visual-report.json`.

| Grupo | Verificações | Resultado |
|---|---|---|
| Boot e login | Tela de boot; tela de login; entrada local → desktop | 3/3 |
| Área de trabalho | 8 ícones; relógio da barra; menu Iniciar com 8 apps; Escape fecha menu | 4/4 |
| Janelas | Abrir cada um dos 8 apps; 2 janelas simultâneas; arrasto; redimensionamento; minimizar/restaurar; maximizar/restaurar | 14/14 |
| Terminal | Comandos reais (`help`, `mkdir`, `cd`, `pwd`, `theme`, `credits`); rejeição de shell; navegação virtual | 3/3 |
| Teclado | Calculadora 7 + 8 = 15 por teclado; busca `Ctrl+K` com ↑↓/Enter | 2/2 |
| Responsivo | Viewport 390×844: login, desktop, menu e calendário sem estouro horizontal | 3/3 |

Screenshots-chave: `02-login.png`, `03-desktop.png`, `04-startmenu.png`,
`05-windows-two.png`, `06-windows-resized.png`, `07-window-maximized.png`,
`08-terminal.png`, `09-calculator.png`, `10-palette-result.png`,
`11-mobile-login.png`–`14-mobile-calendar.png`, `app-*.png` (8 apps).

## Critérios de aceitação

| Critério | Status | Evidência |
|---|---|---|
| Desktop virtual funcional | ✅ | `Desktop.tsx`, smoke, shots `03-desktop.png` |
| Janelas interativas (arrastar, redimensionar, min/max/fechar, alternar) | ✅ | `reducer.ts`, 7 testes; 8 verificações visuais |
| 8 apps com funcionalidade real | ✅ | Abrimento visual dos 8; testes de Files, Terminal, Calendar, Calculator, busca |
| Login funcionando | 🟡 Local testado e visualizado; Firebase Auth depende de projeto do usuário | `auth/service.ts`; pendente ao deploy com Firebase |
| Dados persistirem na nuvem | 🟡 Adaptador Firestore + regras prontos e revisados; não exercido sem projeto | `firebase.adapter.ts`, `firestore.rules` |
| Contas isoladas | ✅ Local por UID (testes); regra Firestore por `request.auth.uid`; validação ao vivo pendente | `local.adapter.test.ts`, `service.test.ts`, `firestore.rules` |
| Sem servidor no PC do usuário | ✅ Build/preview/testes na VM; entrega estática | `vite.config.ts`, workflow Actions |
| Sem dependência de serviço pago | ✅ Stack gratuita documentada; nenhum billing ativado | `README.md`, `docs/SECURITY.md` |
| Testes essenciais aprovados | ✅ 47/47 unitários + 29/29 visuais | Este relatório |
| URL pública / repositório remoto | ❌ Não executado: ambiente sem credencial GitHub válida | Workflow e `docs/DEPLOYMENT.md` prontos |

## Problemas encontrados na Fase 2 e corrigidos

1. `usePersistedState` poderia gravar após troca de sessão; timer agora é cancelado
   na limpeza e o adapter nulo é ignorado.
2. `fs.cwd`/`terminal.cwd` podiam apontar para pasta excluída; correção automática
   para a raiz quando o nó não existe.
3. Importação de backup não recarregava os apps; agora valida o JSON e recarrega;
   exportação passou a tratar falhas com notificação de erro.
4. Reducer de resize não mantinha x/y ≥ 0; passou a clampar; abertura de janela
   respeita a largura/altura da viewport (funciona em telas estreitas).
5. Busca global aceitava apenas Enter no primeiro resultado; passou a ter
   navegação ↑/↓ e destaque do resultado ativo.
6. Calculadora aceitava teclas mesmo com foco em campos de texto; guarda adicionada.
7. CSS responsivo ampliado: barra de tarefas, menu Iniciar, ícones da área,
   calendário e modal funcionam em largura ≤ 640px.
8. Foram adicionados 9 testes novos (terminal, reducer, serviço de armazenamento).

## Limitações remanescentes (honestas)

1. **Repositório e URL pública não criados**: sem credencial GitHub válida neste
   ambiente (`gh` sem login; token ausente/inválido). O workflow está pronto.
2. **Firebase ao vivo não exercido**: sem projeto/chaves; login por e-mail/senha e
   sync Firestore permanecem pendentes do console gratuito do usuário.
3. Cotas gratuitas não foram estressadas (tráfego zero no ambiente de entrega).
4. Sites com `X-Frame-Options` não cabem no iframe interno; abrem em nova aba.

## Checklist manual após o deploy

1. URL → boot → login local; criar nota e recarregar (persiste).
2. Files: pasta/arquivo, upload e download; Terminal: `help`, `mkdir`, `theme`, `credits`.
3. Settings: tema, papel de parede, exportar/importar backup JSON.
4. (Nuvem) Dois e-mails diferentes confirmam isolamento dos dados.
