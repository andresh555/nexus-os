# Relatório técnico — Estabilização NEXUS OS 1.2.0 (pré-requisito da Fase 3)

Data: 2026-01-01 · Ambiente: Cloud VM Linux (Node.js v22.24.0, npm 10.9.9, Chromium headless via Playwright)
Escopo: corrigir os 8 itens da auditoria independente **sem recriar o projeto, sem trocar a
arquitetura e sem remover funcionalidades**, mantendo GitHub Pages e orçamento R$ 0.

---

## 1. Resumo executivo

| Item da auditoria | Estado | Evidência principal |
|---|---|---|
| 1. Compartilhamento de estado (Files ↔ Terminal) | ✅ Corrigido | `StorageService` único por sessão + hook ligado a ele; teste jsdom de integração (App completo) e teste em Chromium real (Terminal `mkdir` → aparece no Files aberto; Files "Nova pasta" → aparece no `ls`) |
| 2. Salvamento pendente ao fechar | ✅ Corrigido | Timer de debounce moveu-se do componente para o serviço; flush em `pagehide`/`beforeunload`/`visibilitychange`/`close()`; teste em Chromium fecha a janela logo após digitar e reabre o arquivo com o texto lá; testes unitários de `close()` e `pagehide` |
| 3. Falhas de salvamento | ✅ Corrigido | Indicador "Salvo / Salvando… / Não salvo" na barra de tarefas, toast de erro, painel com causa + "Tentar novamente"/"Redefinir", confirmação real no Ctrl+S; teste real forçando `QuotaExceededError` |
| 4. Firebase / deploy | ✅ Corrigido (código) · 🟡 não publicado | Workflow gera `public/firebase-config.json` a partir de GitHub Secrets; script testado nos 4 cenários; build com config validado em navegador (login e-mail/senha aparece); falta apenas o repositório/projeto reais do usuário |
| 5. Estrutura no Firestore | ✅ Corrigido | `users/{uid}/data/{chave}` (pequenos), `users/{uid}/fs/meta` (metadados sem conteúdo), `users/{uid}/fs/meta/files/{nodeId}/parts/{indice}` (partes ≤ 400 mil caracteres); testes do adaptador com fake que valida paridade de caminho do SDK; regras atualizadas |
| 6. Dependências | ✅ Corrigido | 290/290 `resolved` no `registry.npmjs.org`; `.npmrc` fixa o registro oficial; instalação limpa com cache novo e registro oficial: **228 pacotes, 457 requisições a registry.npmjs.org, 0 a espelhos, exit 0**; typecheck, 113 testes e build passam |
| 7. Testes | ✅ Feito | 47 → **113 testes (16 arquivos)**; + 33 verificações de integridade em Chromium real |
| 8. Validação final | ✅ Feito no que é verificável aqui | Testes + build + navegador real + regressão das funções antigas; limitações documentadas na seção 8 |

**Conclusão:** os problemas críticos de integridade, persistência e armazenamento estão
resolvidos e testados para o que o ambiente permite verificar. Restam duas pendências
**externas ao ambiente** (projeto Firebase real e credenciais GitHub para publicar), que
estão descritas com honestidade na seção 8 — nenhuma delas é código faltando.

---

## 2. Arquitetura encontrada (antes de qualquer mudança)

- React 19 + TypeScript + Vite, SPA estática (`base: './'`) para GitHub Pages; 8 apps com `React.lazy`.
- `core/storage`: `StorageAdapter` com `LocalAdapter` (`localStorage`, namespace `nexus.v1:<uid>:<chave>`)
  e `FirebaseAdapter` (Firestore); `StorageService` criado em `AppProvider` a cada mudança de objeto de sessão.
- `core/usePersistedState`: cada componente tinha **sua própria cópia** em `useState`, carregava ao montar,
  gravava com debounce local (timer no componente) e ignorava erros com `.catch(() => undefined)`.
- `AppProvider` recriava o `StorageService` quando o perfil mudava (ex.: editar o nome), e não havia
  nenhuma coordenação entre componentes que usavam a mesma chave.

Tudo isso foi preservado como base; as mudanças são incrementais sobre os mesmos arquivos/módulos.

---

## 3. Diagnóstico e correção por item

### 3.1 Estado compartilhado (item 1)
Causa: estado local por componente + sementes com `id` aleatório (`initialFs()`), então Files e Terminal
divergiam ao usar `fs.nodes`/`fs.cwd`.
Correção:
- `StorageService` virou um **store por chave lógica** (`loaded`, `value`, `rev`, `savedRev`, `subs`), com
  `subscribeKey`, `getSnapshot`, `stage` (atualização funcional sobre o valor mais recente) e `applyExternal`.
- `usePersistedState` passou a ser um adaptador fino sobre o serviço (`useSyncExternalStore`), mantendo a
  assinatura `[valor, set, pronto]` para os apps.
- Ids determinísticos na semente (`dir-documentos`, `file-boas-vindas`).
- `SearchPalette` passou a ler pelo hook (estado vivo) em vez de consultar o storage direto.

### 3.2 Salvamento pendente (item 2)
Causa: o timer de debounce vivia no componente e era cancelado no unmount; não havia flush em fechamento de
aba nem serialização (uma escrita lenta podia sobrescrever outra mais nova); `stage` era aceito antes de a
chave carregar (podendo sobrescrever dados reais com o valor inicial).
Correção em `src/core/storage/service.ts`:
- Debounce (250 ms) e fila **serializada** por chave dentro do serviço — fechar a janela não cancela nada.
- `flush()`/`drain()` e `whenSaved(chave)` (só resolve após o adapter confirmar; rejeita com o erro).
- Listeners de `pagehide`, `beforeunload` e `visibilitychange` registrados em `init()`.
- `close()` faz flush antes de encerrar a sessão (logout/troca de usuário).
- `stage` recusado antes do carregamento, após `close()` ou durante restauração de backup.
- `FilesApp` entrega o rascunho do editor ao store no unmount (fechar a janela com edição não salva).

### 3.3 Falhas de salvamento visíveis (item 3)
- `errors.ts`: `StorageError` com códigos `corrupt | quota | unavailable | denied | offline | too-large | invalid | not-ready | unknown` e mapeamento dos erros do `localStorage`/Firestore.
- `SaveIndicator.tsx` (barra de tarefas): "Salvo", "Salvando…", "Não salvo (N)"; toast em toda nova falha; painel com o conjunto, a fase (leitura/gravação), a causa e ações "Tentar novamente" / "Redefinir".
- `StorageGate.tsx`: cada app espera as chaves que usa; em falha de leitura mostra erro com "Tentar novamente" e "Redefinir este conjunto" (só a chave afetada, preservando o original).
- `FilesApp`: Ctrl+S só mostra "Arquivo salvo" depois de `whenSaved('fs.nodes')`; em falha, "Arquivo NÃO foi salvo".
- `LocalAdapter`: JSON inválido → erro `corrupt` sem apagar o texto original; cota → `quota`.
- `schema.ts`: validação/normalização por chave (fs com raiz, sem ciclos/ids duplicados/órfãos; agenda com data/hora válidas).

### 3.4 Firebase e deploy por GitHub Secrets (item 4)
- `scripts/write-firebase-config.mjs`: lê `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` (obrigatórios) e `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_MEASUREMENT_ID` (opcionais); grava `public/firebase-config.json`; sem os obrigatórios **remove** a config e sai com 0 (modo local); com `FIREBASE_CONFIG_REQUIRED=1` falha (exit 1); valida `projectId`.
- `.github/workflows/deploy-pages.yml`: `npm ci` → **Generate Firebase config from GitHub Secrets** (`env: ${{ secrets.FIREBASE_* }}`) → `npm run typecheck` → `npm run build` → upload/deploy Pages.
- Nenhuma credencial privada: só a configuração pública do app web; `public/firebase-config.json` continua no `.gitignore` e fora do repositório.
- `auth/service.ts`: `init()` memoizado, exige os 4 campos, reutiliza/cria o app nomeado `nexus-os` (`getApps()`), evitando `duplicate-app`; falha de inicialização cai para o modo local.
- Modo local preservado (validado nos roteiros de navegador sem config).

### 3.5 Estrutura no Firestore (item 5)
Antes: um único documento `users/{uid}/data/fs.nodes` com a árvore inteira, incluindo conteúdo de todos os arquivos.
Agora (`fs-cloud.ts` + `firebase.adapter.ts` + `firestore.rules`):
- `users/{uid}/data/{chave}` → chaves pequenas (`settings`, `notes.items`, `calendar.events`, `terminal.history`, `store.installed`, `fs.cwd`), com guarda de ~900 KB.
- `users/{uid}/fs/meta` → metadados da árvore (pastas + nome/tipo/pai/tamanho/nº de partes/`updatedAt` dos arquivos), **sem conteúdo**.
- `users/{uid}/fs/meta/files/{nodeId}/parts/{indice}` → conteúdo de cada arquivo em partes de até 400 000 caracteres (corte seguro para pares substitutos UTF-16), só as partes alteradas são regravadas e partes excedentes/removidas são apagadas; lotes de 450 operações; fila `fsQueue` serializa gravações de `fs.nodes`.
- Limites: arquivo > 8 000 000 caracteres é recusado na nuvem com erro `too-large` visível; documento > ~900 KB recusado.
- Regras: `isOwner(uid)` para `data/{key}`, `fs/meta` e `fs/meta/files/{nodeId}/parts/{partId}`; todo o resto `if false`.

### 3.6 Dependências (item 6)
- `package-lock.json`: 290 entradas `resolved` reescritas de `registry.npmmirror.com` para `https://registry.npmjs.org`; versão do projeto 1.2.0 (`package.json` e raiz do lock).
- `.npmrc`: `registry=https://registry.npmjs.org/`, `replace-registry-host=always`, `fund=false`, `audit=false`.
- Instalação limpa validada (ver seção 5).

### 3.7 Backup (robustez adicional relacionada aos itens 2–3)
- Exportação: `createBackup()` faz flush, valida cada conjunto e gera envelope `nexus-os-backup` v2 (`format`, `version`, `app`, `exportedAt`, `profile`, `data`, `warnings`); o download agora anexa o link ao DOM e só revoga a URL depois (evita cancelamento em alguns navegadores).
- Importação: `restoreBackup()` valida tudo antes, aplica com semântica de substituição (remove chaves conhecidas ausentes do backup), faz **rollback** se alguma escrita falhar, ignora chaves desconhecidas/perigosas (`__proto__`) e avisa apps abertos.

---

## 4. Arquivos modificados e criados

### Modificados (32 arquivos)
```
.github/workflows/deploy-pages.yml      README.md
firebase/firestore.rules                package.json / package-lock.json
docs/ARCHITECTURE.md                    docs/DEPLOYMENT.md
docs/SECURITY.md                        docs/TEST_REPORT.md
src/App.tsx                             src/state/AppProvider.tsx
src/core/usePersistedState.ts           src/styles/global.css
src/core/auth/AuthContext.tsx           src/core/auth/service.ts
src/core/settings/SettingsContext.tsx   src/core/storage/adapter.ts
src/core/storage/local.adapter.ts       src/core/storage/local.adapter.test.ts
src/core/storage/service.ts             src/core/storage/service.test.ts
src/core/storage/firebase.adapter.ts
src/desktop/BootScreen.tsx              src/desktop/SearchPalette.tsx
src/desktop/Taskbar.tsx
src/apps/files/FilesApp.tsx             src/apps/files/fs.service.ts
src/apps/notes/NotesApp.tsx             src/apps/calendar/CalendarApp.tsx
src/apps/settings/SettingsApp.tsx       src/apps/terminal/TerminalApp.tsx
src/apps/terminal/commands.ts
```

### Criados
```
.npmrc
scripts/write-firebase-config.mjs
src/core/firebase-constants.ts
src/core/StorageGate.tsx
src/core/usePersistedState.test.tsx
src/core/storage/errors.ts
src/core/storage/schema.ts
src/core/storage/schema.test.ts
src/core/storage/fs-cloud.ts
src/core/storage/fs-cloud.test.ts
src/core/storage/firebase.adapter.test.ts
src/core/storage/service.integrity.test.ts
src/core/storage/backup.test.ts
src/core/storage/test-adapter.ts
src/desktop/SaveIndicator.tsx
src/integration/sharing.test.tsx
qa/integrity-check.mjs
qa/cloud-mode-check.mjs
qa/integrity-report.json
qa/cloud-mode-report.json
qa/shots/integrity-*.png (11: 9 de integridade + 2 do modo nuvem)
docs/STABILIZATION_REPORT.md (este)
```
(também regenerados: `dist/`, `qa/visual-report.json`, `qa/shots/` da regressão.)

---

## 5. Testes e resultados

### 5.1 Instalação limpa + lockfile
- `rm -rf node_modules` → `NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ npm ci --cache /tmp/npm-cache-official --loglevel=http`
- Resultado: `added 228 packages in 3m`, `exit 0`, **457** requisições a `registry.npmjs.org`, **0** a `npmmirror`; `node_modules/.package-lock.json` com 228 `resolved` em `https://registry.npmjs.org`.
- Nota de ambiente: a VM define `NPM_CONFIG_REGISTRY=https://registry.npmmirror.com` globalmente; o `.npmrc` do projeto fixa o registro oficial e o teste acima sobrescreve a variável para provar que a instalação funciona no registro oficial.

### 5.2 Typecheck, testes e build (após a instalação limpa)
| Comando | Resultado |
|---|---|
| `npm run typecheck` | Sem erros |
| `npx vitest run` | **16 arquivos, 113 testes, 113 passaram, 0 falharam** |
| `npm run build` | Sucesso (`✓ built in 3.84s`); `dist/index.html` com `./assets/...`; aviso só de chunk > 500 kB (já existia) |
| Build com config (fake) | `dist/firebase-config.json` gerado com os campos dos Secrets |
| Build sem Secrets | `dist/firebase-config.json` ausente (modo local) |

### 5.3 Detalhe dos testes novos/atualizados
| Arquivo | Testes | Cobre |
|---|---:|---|
| `service.integrity.test.ts` | 13 | Assinatura compartilhada; debounce agrupa alterações; **gravações concorrentes serializadas** (gate `hold`: 3 versões → grava `v1` e `v3`, nunca `v2` por cima de `v3`); `close()` com pendência; `pagehide`; **recarregar** (novo serviço lê o que ficou); falha `quota` visível, valor preservado, `retry`; `whenSaved` resolve/rejeita; falha de leitura bloqueia `stage`; corrompido + `resetKey`; evento externo (outra aba) só aplicado sem pendência local; **isolamento por UID** com `localStorage` real |
| `usePersistedState.test.tsx` | 8 | Editor e Viewer (mesma chave) atualizam juntos; atualizações funcionais sequenciais; **desmontar logo após editar persiste após o debounce**; remontagem restaura; escrita recusada antes de carregar; `StorageGate` erro + retry; `SaveIndicator` "Não salvo" → tentar novamente → "Salvo"; fases de saúde |
| `backup.test.ts` | 11 | Envelope v2; flush antes de exportar; corrompido fora com aviso; round-trip; substituição remove ausentes; apps abertos atualizados; inválido rejeitado sem alteração; **rollback** em falha no meio; mapa legado e chaves perigosas ignoradas; UIDs distintos não compartilham estado |
| `firebase.adapter.test.ts` | 11 | App nomeado único; `data/{key}`; >900 KB recusado; `permission-denied`→`denied`; `fs.nodes` **não** existe em `data/`; meta sem conteúdo; 1 arquivo pequeno = 1 parte; grande = 3 partes ≤ 400 mil caracteres; só alterado regravado; redução/remoção apaga partes; `listKeys`; `removeFs`; >8 M recusado; caminhos só em `users/uid-1/`; fake valida paridade de caminho do SDK |
| `schema.test.ts` | 11 | Normalização/validação de fs (órfãos, ciclos, ids duplicados, raiz), agenda (data/hora) e settings |
| `fs-cloud.test.ts` | 10 | Corte/rejunção de conteúdo (inclui emoji/surrogates), plano de diferenças, montagem da árvore, contagem de partes |
| `local.adapter.test.ts` | 6 | Inclui corrupção → `corrupt` com original preservado e cota → `quota` |
| `service.test.ts` | 3 | Backup/clearAll/Firestore isolado (atualizados ao novo formato) |
| `src/integration/sharing.test.tsx` | 1 | **App completo em jsdom**: login → Files + Terminal abertos → `mkdir Projetos` aparece no Files; "Nova pasta" aparece no `ls`; `rm` remove do Files |
| Antigos (reducer 7, fs 6, terminal 15, datas 4, busca 3, calculadora 3, smoke 1) | 39 | Todos passam sem alteração de comportamento |

### 5.4 Regressão em navegador real — `qa/visual-check.mjs`
**29/29**, 0 erros de runtime/console: boot, login local, 8 ícones, menu Iniciar, abrir os 8 apps,
2 janelas, arrastar, redimensionar, minimizar/restaurar, maximizar/restaurar, Terminal (comandos,
navegação, rejeição de shell), Calculadora por teclado, busca Ctrl+K, responsivo 390×844.
Screenshots em `qa/shots/`, relatório em `qa/visual-report.json`.

### 5.5 Integridade em navegador real — `qa/integrity-check.mjs`
**33/33**, 0 erros inesperados. Passo a passo executado contra o `dist/` de produção em Chromium:
1. Login local; indicador presente e "Salvo" em repouso.
2. Files abre com a semente (`Documentos`, `boas-vindas.txt`); Terminal `mkdir Projetos` → aparece no Files aberto; "Nova pasta" no Files → aparece no `ls`.
3. Editor: digitar → aviso "alterações não salvas" → **fechar a janela imediatamente** → dado persiste no `localStorage` e, ao reabrir o arquivo, o texto está lá.
4. Ctrl+S → toast "Arquivo salvo" só após confirmação; indicador volta a "Salvo".
5. Recarregar → sessão restaurada, `Projetos`, `fs.cwd` (pasta atual) e conteúdo salvo preservados.
6. Forçar `QuotaExceededError` em `setItem` de `fs.nodes` → `mkdir Falha` → indicador "Não salvo", toast "Falha ao salvar — alterações não confirmadas", nada gravado; painel mostra "Arquivos — gravação" e "O armazenamento está cheio…"; restaurar e "Tentar novamente" → "Salvo", dado gravado; sobrevive a recarregar.
7. Corromper `fs.cwd` → `StorageGate` com "Não foi possível carregar seus dados" e a chave; "Redefinir este conjunto" restaura o Files sem perder `fs.nodes`; indicador volta a "Salvo".
8. Backup: exportar baixa `nexus-backup-2026-…json` v2 com `fs.nodes` e `terminal.history`; criar `DepoisDoBackup`; importar restaura (some `DepoisDoBackup`, voltam `Projetos`/`Falha`) e recarrega a página.
9. Isolamento: outro visitante não vê `Projetos`/`Falha`; ao voltar ao primeiro usuário, os dados dele continuam intactos.

Screenshots novos: `qa/shots/integrity-01-saved.png` … `integrity-09-isolation.png`.

### 5.6 Modo nuvem com configuração gerada — `qa/cloud-mode-check.mjs`
**4/4** com `dist/firebase-config.json` gerado pelo script a partir de variáveis `FIREBASE_*` (projeto
fictício): a tela de login passa a pedir e-mail + senha e não mostra o aviso de modo local; tentativa de
login mostra "Falha na autenticação (auth/api-key-not-valid…)" e permanece na tela de login.
Depois o `dist/` foi reconstruído sem Secrets (modo local, sem `firebase-config.json`).

---

## 6. Itens descobertos e corrigidos durante a estabilização

1. **Caminho inválido no Firestore para as partes dos arquivos** (pego ao revisar o SDK): a coleção
   `users/{uid}/fs/files/{nodeId}/parts` tinha 6 segmentos (profundidade inválida; o SDK real lançaria
   "Collection references must have an odd number of segments"). Corrigido para
   `users/{uid}/fs/meta/files/{nodeId}/parts` e o fake do teste passou a validar a paridade de
   documentos/coleções como o SDK — assim qualquer regressão futura quebra o teste.
2. **Download do backup**: `URL.revokeObjectURL` era chamado na mesma tick do `a.click()` sem o link no DOM
   (pode cancelar o download em Firefox/Safari). Agora o link é anexado, clicado, removido, e a URL é
   revogada depois (60 s).
3. **`FirebaseAdapter.init()`** criava `initializeApp(config)` a cada login (duplicate-app); agora reutiliza
   app nomeado `nexus-os`.
4. **`SettingsProvider.patch`** atualizava estado com efeito colateral dentro do updater; passou a usar o
   hook compartilhado com atualização funcional.
5. **`AppProvider`** recriava o `StorageService` ao renomear o perfil; agora a identidade do serviço é
   `modo:uid` e `close()` faz flush ao trocar de sessão.
6. **Upload no Files**: nomes duplicados no mesmo lote, `FileReader` sem `onerror`, arquivo gigante sem
   aviso — agora há de-duplicação no lote, `onerror` e limite de 2 000 000 caracteres com aviso do que foi ignorado.
7. **Agenda** aceitava data vazia/inválida (evento invisível); agora valida data/hora/título antes de salvar.
8. **`LocalAdapter.get`** devolvia `null` em JSON corrompido (perda silenciosa); agora erro `corrupt`.

---

## 7. Como publicar (resumo; passo a passo em `docs/DEPLOYMENT.md`)

1. Criar o repositório `nexus-os` e enviar a branch `main`.
2. Em GitHub → Settings → Pages → Source: **GitHub Actions**.
3. (Modo nuvem) Criar o projeto Firebase Spark, ativar Auth E-mail/Senha, criar o Firestore em modo
   production e publicar `firebase/firestore.rules`.
4. Cadastrar os Secrets `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`,
   `FIREBASE_APP_ID` (e opcionalmente `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`,
   `FIREBASE_MEASUREMENT_ID`).
5. Push em `main` → o workflow gera a config, roda typecheck/build e publica. Sem Secrets, o site sai em modo local.

---

## 8. Limitações e problemas que NÃO puderam ser resolvidos neste ambiente

1. **Projeto Firebase real ausente.** Não há projeto/credenciais do usuário no ambiente. O adaptador
   Firestore e as regras foram validados com um fake que replica o SDK (incluindo paridade de caminhos)
   e o build com config foi validado em navegador até a tela de login; **não foi feito** login real,
   escrita/leitura real no Firestore, nem teste ao vivo das regras com duas contas. É o primeiro item do
   checklist pós-publicação (Parte C de `DEPLOYMENT.md`).
2. **GitHub remoto/token ausentes.** Não existe `.git` nem credencial válida (`gh` sem login). O workflow
   foi revisado e o YAML é válido, mas não foi executado no GitHub Actions nem publicado em URL pública.
3. **Escrita na nuvem ao fechar a aba (`pagehide`)** é "melhor esforço": o Firestore não garante conclusão
   de escrita assíncrona durante o descarregamento da página (no modo local é síncrono e garantido). O
   debounce de 250 ms e o flush reduzem a janela de risco; ainda assim, edições feitas no instante exato
   de fechar a aba no modo nuvem podem não chegar ao servidor — o indicador "Não salvo" aparece ao reabrir
   se a gravação tiver falhado, e há nova tentativa manual.
4. **Cota do `localStorage` (~5 MB por origem).** Ao encher, a gravação falha visivelmente e os dados
   continuam em memória para nova tentativa; não há migração automática para IndexedDB (fora do escopo).
5. **Limites de tamanho**: upload no Files limitado a 2 000 000 caracteres (texto/data URL); na nuvem,
   arquivo acima de 8 000 000 caracteres é recusado com aviso (o modo local não tem esse limite além da cota).
6. **Backup contém apenas conjuntos já persistidos**: chaves que nunca foram gravadas (ex.: `settings`
   ainda nos valores padrão) não aparecem no JSON exportado; ao restaurar, voltam ao padrão.
7. **Aviso de chunk > 500 kB** no build (bundle do Firebase carregado só no modo nuvem); não afeta o
   funcionamento e é anterior à estabilização.
8. `qa/shots` e relatórios JSON são evidências de execução local na VM; não fazem parte do artefato publicado.

---

## 9. Critério de conclusão

| Critério | Situação |
|---|---|
| Integridade (estado compartilhado, concorrência, corrupção) resolvida e testada | ✅ unitários + integração + navegador |
| Persistência confiável (fechar, recarregar, falha visível, retry) resolvida e testada | ✅ unitários + navegador |
| Armazenamento na nuvem em documentos separados + metadados + regras | ✅ implementado e testado com fake do SDK; 🟡 validação ao vivo depende do projeto Firebase |
| Deploy gera config a partir de GitHub Secrets sem credenciais privadas | ✅ script/workflow testados; 🟡 execução no GitHub Actions depende de credencial do usuário |
| `package-lock.json` no registro oficial + instalação limpa + build | ✅ |
| Testes dos 6 cenários pedidos | ✅ (compartilhamento Files↔Terminal; gravações concorrentes; fechamento com pendências; recarregamento; falhas de persistência; isolamento entre usuários) |
| Navegador real + regressão das funcionalidades antigas | ✅ 29/29 + 33/33 + 4/4 |

**Recomendação:** a Fase 3 pode começar para todo o código verificável neste ambiente. Antes de considerar
o modo nuvem "entregue", executar a Parte C de `docs/DEPLOYMENT.md` com o projeto Firebase e o repositório
reais do usuário (checklist de 8 itens).
