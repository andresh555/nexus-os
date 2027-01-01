# Publicação — NEXUS OS 1.2.0 (tudo gratuito)

Este guia leva o código ao ar em dois serviços gratuitos: **GitHub Pages** (site estático)
e **Firebase Spark** (login e banco em nuvem). Nenhuma etapa exige cartão de crédito.

## Pré-requisitos que ficam fora do código

- Conta gratuita no GitHub.
- (Opcional, mas desejado) Conta gratuita no Google/Firebase para o modo nuvem.

O código e os testes já estão prontos no ambiente remoto de build; o PC do usuário
não instala Node, Docker nem banco local.

## Estado atual da publicação (Estabilização 1.2.0)

- Build estático validado: `npm run build` gera `dist/` com assets relativos
  (`./assets/...`, `./firebase-config.json`).
- Workflow `.github/workflows/deploy-pages.yml` válido (YAML verificado) e atualizado:
  `npm ci` → **Generate Firebase config from GitHub Secrets** → `npm run typecheck` →
  `npm run build` → `upload-pages-artifact` → `deploy-pages`.
- O script `scripts/write-firebase-config.mjs` foi testado nos três cenários: sem
  Secrets (publica em modo local, exit 0), Secrets obrigatórios ausentes com
  `FIREBASE_CONFIG_REQUIRED=1` (exit 1), Secrets completos (gera
  `public/firebase-config.json`, incluído em `dist/`). Também foi validado em
  navegador real que, com a config presente, a tela de login passa a ser
  e-mail/senha (modo nuvem) e que uma config inválida falha de forma visível.
- **Bloqueio real**: o ambiente de build não possui credencial GitHub (`gh` sem
  login; sem token válido; sem remoto configurado) nem projeto Firebase real.
  Portanto não há remoto, Pages nem URL pública ainda, e o modo nuvem não foi
  exercitado contra um projeto Firebase de verdade. Os comandos abaixo são
  exatamente o que um ambiente autenticado executa; nenhum token deve ser colado
  em mensagem pública ou no código.

## Parte A — Repositório e GitHub Pages

1. No GitHub, crie um **repositório público** chamado `nexus-os` (sem inicializar com README).
2. No ambiente de build, dentro da pasta `nexus-os`:

```bash
git init
git add .
git commit -m "NEXUS OS 1.2.0 — desktop web gratuito"
git branch -M main
git remote add origin https://github.com/<SEU_USUARIO>/nexus-os.git
git push -u origin main
```

3. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. O workflow `.github/workflows/deploy-pages.yml` instala (`npm ci`), gera a config
   Firebase, roda `npm run typecheck`, compila (`npm run build`) e publica `dist/` a
   cada push em `main`.
5. URL final:

```
https://<SEU_USUARIO>.github.io/nexus-os/
```

> O `base: './'` no Vite e o `fetch('./firebase-config.json')` fazem os assets e a
> config funcionarem nesse subcaminho sem configuração extra.

## Parte B — Firebase Authentication + Firestore (Spark, sem billing)

1. Acesse <https://console.firebase.google.com/> e crie um projeto. Escolha o plano
   **Spark** (gratuito). **Não** ative o plano Blaze/cobrança.
2. **Authentication → Sign-in method → E-mail/Password → Enable → Save**.
3. **Firestore Database → Create database**: modo production, região próxima (ex.: `southamerica-east1`).
4. Na aba **Rules**, substitua pelo conteúdo de `firebase/firestore.rules` e publique.
   O `firestore.indexes.json` pode permanecer vazio nesta versão.
5. **Project settings → General → Your apps → Web (`</>`)**: registre um app e copie os
   valores de `firebaseConfig`.
6. Cadastre os **Secrets do repositório** em
   **Settings → Secrets and variables → Actions → New repository secret**:

   | Secret | Obrigatório | Origem no `firebaseConfig` |
   |---|---|---|
   | `FIREBASE_API_KEY` | sim | `apiKey` |
   | `FIREBASE_AUTH_DOMAIN` | sim | `authDomain` |
   | `FIREBASE_PROJECT_ID` | sim | `projectId` |
   | `FIREBASE_APP_ID` | sim | `appId` |
   | `FIREBASE_STORAGE_BUCKET` | não | `storageBucket` |
   | `FIREBASE_MESSAGING_SENDER_ID` | não | `messagingSenderId` |
   | `FIREBASE_MEASUREMENT_ID` | não | `measurementId` |

   Esses valores são a **configuração pública do app web** (ficam no bundle de
   qualquer app Firebase; a proteção real é Auth + regras do Firestore). Nenhuma
   chave privada, service account ou token administrativo é usada ou armazenada.
7. Faça push em `main`. O passo **Generate Firebase config from GitHub Secrets** roda
   `node scripts/write-firebase-config.mjs`, que grava `public/firebase-config.json`
   (fora do git, veja `.gitignore`) e o build o copia para `dist/`. O login por
   e-mail/senha e a sincronização por usuário passam a funcionar.
   - Se **algum** Secret obrigatório faltar, o script remove a config e o deploy
     segue em **modo local** (o site continua funcional como visitante).
   - Para transformar a ausência de Secrets em erro de build, defina a variável de
     ambiente `FIREBASE_CONFIG_REQUIRED=1` no passo do workflow.

### Desenvolvimento local da config (opcional, sem CI)

Para testar o modo nuvem localmente, crie `public/firebase-config.json` manualmente
a partir de `public/firebase-config.example.json` e rode `npm run build` (o build
local não executa o script, então o arquivo é preservado). Ele continua no
`.gitignore` e nunca deve ser commitado.

### Estrutura gravada no Firestore

```
users/{uid}/data/{chave}                          → { value, updatedAt }  (settings, notes.items, calendar.events, terminal.history, store.installed, fs.cwd)
users/{uid}/fs/meta                               → metadados da árvore (pastas + metadados dos arquivos, SEM conteúdo)
users/{uid}/fs/meta/files/{nodeId}/parts/{indice} → conteúdo de CADA arquivo, em partes de até 400 mil caracteres
```

- Um arquivo grande nunca vai inteiro para um único documento: é dividido em partes
  (`000000`, `000001`, …) e só as partes alteradas são regravadas.
- Documentos genéricos são recusados acima de ~900 KB (limite do Firestore é 1 MiB).
- Arquivos acima de 8 milhões de caracteres são recusados na nuvem com aviso visível.
- Pastas não geram documentos de conteúdo. Nada é armazenado em coleção pública.

### O que as regras garantem

```
users/{uid}/data/{key}                         → permitido apenas se request.auth.uid == uid
users/{uid}/fs/meta                            → idem
users/{uid}/fs/meta/files/{nodeId}/parts/{id}  → idem
todo o resto                                   → negado (if false)
```

Um usuário nunca lê nem escreve a árvore de outro. O caminho das partes tem
profundidade par de documento (coleção com 7 segmentos), exatamente como o SDK
modular do Firestore exige — validado por um fake que replica a checagem de
paridade do SDK nos testes do adaptador.

## Parte C — Verificação pós-publicação

- [ ] A URL do GitHub Pages carrega a tela de boot e o login.
- [ ] Sem Secrets: modo local funciona (visitante, criar nota, recarregar, dado persiste).
- [ ] Com Secrets: a tela de login pede e-mail/senha (modo nuvem aparece).
- [ ] Modo nuvem: cadastrar dois e-mails e confirmar que cada um vê só os próprios dados
      e que o console do Firestore mostra `users/{uid}/fs/meta` e
      `users/{uid}/fs/meta/files/{nodeId}/parts/*` (e **não** um documento com todos os arquivos).
- [ ] Files: criar pasta/arquivo, enviar um arquivo local, editar, recarregar e baixar o conteúdo.
- [ ] Terminal: `help`, `ls`, `mkdir`, `theme light`, `credits`.
- [ ] Indicador de salvamento na barra de tarefas: "Salvo" após gravar.
- [ ] Settings: trocar tema e papel de parede; exportar e importar backup JSON.

## Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| Deploy publicado não pede login (modo local) | Secrets `FIREBASE_*` ausentes ou inválidos | Conferir Settings → Secrets and variables → Actions; rodar o workflow de novo |
| Página branca após deploy | `public/firebase-config.json` commitado quebrado | Remover do git; ele é gerado no CI e está no `.gitignore` |
| 404 em assets | Nome do repositório com subpasta inesperada | Manter `base: './'` e usar Actions como fonte |
| "permission denied" no Firestore | Regra não publicada ou desatualizada (versão antiga sem `fs/meta/...`) | Publicar `firebase/firestore.rules` novamente |
| Cadastro falha | E-mail/senha não habilitado no Auth | Ativar E-mail/Password no console |
| Indicador "Não salvo" | Cota do navegador cheia, armazenamento indisponível ou regra negando escrita | Clicar no indicador para ver o detalhe e usar "Tentar novamente"; na nuvem, conferir as regras |
| Arquivo grande recusado na nuvem | Acima de 8 milhões de caracteres | Reduzir o arquivo ou usar o modo local |
| "duplicate-app" no console | Versão antiga criava vários apps Firebase | Corrigido em 1.2.0 (app nomeado `nexus-os` reutilizado) |

## Alternativas gratuitas (se GitHub Pages não bastar)

Netlify Drop, Vercel Static ou Cloudflare Pages também publicam o diretório `dist/`
gratuitamente; o build é estático e qualquer host estático funciona. A ordem recomendada
continua sendo GitHub Pages pelo workflow já incluso.
