# Relatório da Fase 2 — NEXUS OS 1.1.0

## 1. Resumo

A Fase 2 auditou o código existente, corrigiu problemas reais de estado e UI,
validou a interface em navegador Chromium real, ampliou a cobertura de segurança
e preparou a publicação. O build estático continua sem servidor no PC do usuário;
todo processamento ocorreu na VM remota.

## 2. Status objetivo por objetivo

| Entrega | Estado real | Evidência |
|---|---|---|
| URL pública (GitHub Pages) | ❌ Não publicada — ambiente sem credencial GitHub válida | `gh auth status`: não logado; `api.github.com/user` com token atual = HTTP 401; sem remoto |
| Repositório GitHub | ❌ Não criado — bloqueio idêntico ao da URL | Commit local `b9af9f6`; workflow e comandos prontos em `docs/DEPLOYMENT.md` |
| Build/publicação pronta | ✅ `npm run build` OK; assets relativos `./assets/...`; workflow YAML válido | `dist/`; `.github/workflows/deploy-pages.yml` |
| Testes unitários | ✅ **47/47 passando** (eram 38 na Fase 1; +9 na Fase 2) | `docs/TEST_REPORT.md` |
| Testes visuais em navegador real | ✅ **29/29** em Chromium 146; 0 erros de console/runtime | `qa/visual-check.mjs`, `qa/visual-report.json`, `qa/shots/` |
| Segurança do Terminal | ✅ Whitelist; 15 testes; rejeição de operadores de shell; sem `eval`/`fetch`/`spawn` | `src/apps/terminal/commands.ts` |
| Isolamento de contas | ✅ Local por UID testado; regra Firestore por `request.auth.uid` revisada; validação ao vivo pendente | `local.adapter.test.ts`, `service.test.ts`, `firebase/firestore.rules` |
| Exposição de credenciais | ✅ Sem segredo rastreado; `firebase-config.json` ignorado; apenas placeholders | varredura `git ls-files` + grep de padrões sensíveis |
| Backup export/import | ✅ Round-trip testado; validação de JSON; recarregamento após import | `service.test.ts`, `SettingsApp.tsx` |
| Firebase Spark ao vivo | 🟡 Pendente: sem projeto/chaves no ambiente; não inventados e nenhum billing configurado | `docs/DEPLOYMENT.md` Parte B |
| Responsividade | ✅ Viewport 390×844 validado; janelas clampadas à tela; CSS com breakpoints | `qa/shots/11–14` |

## 3. O que foi testado no navegador real

- Boot → login local → área de trabalho; 8 ícones; relógio; menu Iniciar com 8 apps;
  Escape fechando o menu.
- Abrimento dos 8 aplicativos (Files, Notes, Calendar, Terminal, Settings, Store,
  Browser, Calculator); dois aplicativos simultâneos; arrasto pela título;
  redimensionamento pela alça sudeste; minimizar/restaurar pela barra; maximizar/
  restaurar.
- Terminal: `help`, `mkdir Projetos`, `cd`, `pwd`, `theme light`, `credits`;
  comando com `;` rejeitado com mensagem de sandbox.
- Calculadora por teclado físico: 7 + 8 = 15.
- Busca global `Ctrl+K`, navegação ↑/↓ e Enter abrindo o aplicativo selecionado.
- Celular 390×844: login, desktop, menu e calendário sem estouro horizontal.

## 4. Problemas encontrados e corrigidos

1. `usePersistedState` podia gravar no adapter antigo após troca/saída de sessão;
   timer agora é cancelado na limpeza e gravações nulas são ignoradas.
2. `fs.cwd` e `terminal.cwd` podiam apontar para uma pasta excluída; correção
   automática para a raiz quando o nó deixa de existir.
3. Importação de backup não atualizava os aplicativos abertos; o JSON agora é
   validado, as chaves inválidas são rejeitadas e a página recarrega com os dados;
   exportação trata falhas com notificação visível.
4. Reducer de janela não garantia `x/y ≥ 0`; passou a clampar; a abertura agora
   respeita a viewport (essencial em telas estreitas).
5. Busca global só abria o primeiro resultado; ganhou navegação por teclado e
   destaque do item ativo.
6. A Calculadora reagia a teclas mesmo dentro de campos de texto; guarda de foco
   adicionada.
7. CSS responsivo ampliado (barra, menu, ícones, calendário, modal, browser).
8. Cobertura ampliada: terminal (+5), reducer (+1), serviço de armazenamento (+3).

## 5. Segurança — resultado da revisão

- Nenhum `eval`, `new Function`, `innerHTML`, `dangerouslySetInnerHTML`,
  `document.write`, `WebSocket` ou chamada de rede arbitrária no código do app.
- Único `fetch`: leitura local opcional de `./firebase-config.json`.
- Senhas só trafegam para o Firebase Auth; modo local não tem senha; nada de
  senha é escrito em `localStorage`.
- Firestore: `users/{uid}/data/{key}` permite leitura/escrita apenas com
  `request.auth != null && request.auth.uid == uid`; todo o resto é negado.
- Isolamento local: `nexus.v1:<uid>:<chave>`; testes provam que perfis diferentes
  não compartilham dados e que limpeza é por perfil.
- Browser interno: iframe `sandbox=""`; sites com `X-Frame-Options` abrem fora.
- Nenhum serviço pago, nenhum cartão, nenhuma configuração de billing no código.

## 6. Estado real do Firebase (não simulado)

- Não existe projeto Firebase, nem `public/firebase-config.json`, neste ambiente.
- O SDK é carregado dinamicamente; sem config o app roda em modo local e não
  carrega Firestore/Auth.
- Pendências exigem conta gratuita do usuário (passos em `docs/DEPLOYMENT.md`
  Parte B): criar projeto Spark (sem Blaze), habilitar E-mail/Password, criar
  Firestore, publicar `firebase/firestore.rules`, registrar app web, gerar
  `public/firebase-config.json` (gitignored) e publicar.
- Após isso, cadastro/login/logout/recuperação por e-mail e sincronização por UID
  estarão ativos; a validação cruzada com dois usuários deve então ser feita.

## 7. Publicação — por que não há URL ainda e o que falta

Fatos verificados no ambiente:

```text
gh auth status  → You are not logged into any GitHub hosts
GET api.github.com/user com o token disponível → 401 Bad credentials
git remote -v   → vazio; ~/.git-credentials ausente
```

O código não foi inventado para “fingir” deploy. Com uma sessão autenticada
(`gh auth login` ou token com escopo `repo`), a sequência é:

```bash
git branch -M main
git remote add origin https://github.com/<usuario>/nexus-os.git
git push -u origin main
# Repo: Settings → Pages → Source: GitHub Actions
# URL: https://<usuario>.github.io/nexus-os/
```

O workflow compila em `ubuntu-latest` com Node 22 e publica `dist/` a cada push
em `main`; permissões mínimas (`pages: write`, `id-token: write`).

## 8. Limitações conhecidas

1. Repositório/URL pública e Firebase ao vivo continuam pendentes de credenciais
   do usuário; nada foi ativado com pagamento.
2. Cotas Spark (leituras/dia e armazenamento) não foram estressadas.
3. Upload de imagens grandes pode esbarrar no limite de documento do Firestore;
   recomendado modo local para binários grandes.
4. Sites com bloqueio de frame não renderizam no navegador interno.
5. A visualização visual foi feita em headless Chromium; em dispositivos reais
   pode haver pequenas diferenças de fonte.

## 9. Instruções rápidas

- **Local sem conta**: abrir o site → entrar como visitante; dados persistem no
  navegador; `Ctrl+K` abre a busca; ícones da área abrem os apps.
- **Armazenamento**: Settings → Armazenamento: exportar/importar backup JSON.
- **Nuvem gratuita**: seguir `docs/DEPLOYMENT.md` Partes A e B.
- **Rebuild/testes remotos**: `npm ci && npm run test && npm run build`.
