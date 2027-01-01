# NEXUS OS 1.2.0

Ambiente de **desktop virtual que roda inteiramente no navegador**, em stack 100% gratuita.
Não há servidor no computador do usuário: o resultado é um site estático (HTML/CSS/JS)
compilado pelo Vite e hospedado em plataforma gratuita.

> Orçamento: **R$ 0**. Sem cartão de crédito, sem trial pago, sem API paga.

## Funcionalidades

- **Desktop**: área de trabalho com ícones, barra de tarefas, menu Iniciar, relógio,
  notificações e busca global (`Ctrl+K`).
- **Janelas**: arrastar, redimensionar em 8 alças, minimizar, maximizar/restaurar,
  fechar, foco por z-order e botões na barra de tarefas.
- **Aplicativos reais** (não demonstrativos):
  - NEXUS Files — arquivos virtuais com pastas, upload, download e editor de texto.
  - NEXUS Notes — notas com tags, cores, fixação e busca.
  - NEXUS Calendar — agenda mensal com eventos e horários.
  - NEXUS Terminal — console sandbox por whitelist (sem execução arbitrária).
  - NEXUS Settings — conta, temas, papéis de parede, armazenamento, backup.
  - NEXUS Store — catálogo gratuito e gerenciamento de atalhos.
  - NEXUS Browser — favoritos, busca e abertura externa de sites bloqueados a frames.
  - Calculadora — operações com teclado físico.
- **Contas**: Firebase Authentication (E-mail/Senha) quando configurado; modo local
  (visitante) quando não há configuração. Recuperação de senha via e-mail no modo nuvem.
- **Persistência**: adaptador local (`localStorage`) ou nuvem (Cloud Firestore), com a
  mesma interface; dados isolados por UID nas regras de segurança. O estado é
  compartilhado entre janelas abertas (Files ↔ Terminal), gravado com fila
  serializada e reforço de gravação em `pagehide`/`beforeunload`, e o indicador
  **Salvo / Salvando… / Não salvo** na barra de tarefas confirma cada gravação ou
  avisa quando o armazenamento falha (com "Tentar novamente").
- **Personalização**: 6 temas, 6 papéis de parede, cores de destaque, tamanho de ícones.

## Stack (tudo gratuito)

| Camada | Escolha | Licença / cota |
|---|---|---|
| UI | React 19 + TypeScript + CSS próprio | MIT |
| Build | Vite (CI do GitHub Actions) | MIT |
| Ícones | lucide-react | ISC/MIT |
| Hospedagem | GitHub Pages (estático) | Plano gratuito |
| Auth + DB | Firebase Authentication + Cloud Firestore (Spark) | Cota gratuita, sem billing |

## Estrutura

```
nexus-os/
├── .github/workflows/deploy-pages.yml   # build + publish no GitHub Pages
├── .npmrc                               # registro oficial do npm
├── firebase/
│   ├── firestore.rules                  # isolamento por UID (data/* e fs/meta/*)
│   └── firestore.indexes.json
├── scripts/
│   └── write-firebase-config.mjs        # gera public/firebase-config.json a partir de Secrets
├── public/
│   ├── firebase-config.example.json     # modelo; o real fica fora do git
│   └── favicon.svg
├── qa/
│   ├── visual-check.mjs                 # 29 verificações visuais em Chromium real
│   ├── integrity-check.mjs              # 33 verificações de integridade/persistência
│   └── cloud-mode-check.mjs             # 4 verificações do login em modo nuvem (config gerada)
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DEPLOYMENT.md
│   ├── SECURITY.md
│   ├── TEST_REPORT.md
│   └── STABILIZATION_REPORT.md          # relatório técnico da estabilização 1.2.0
└── src/
    ├── core/        # storage (service, schema, adapters, fs-cloud), auth, wm, notify, busca
    ├── desktop/     # desktop, taskbar, SaveIndicator, menu, login, moldura de janela
    ├── apps/        # Files, Notes, Calendar, Terminal, Settings, Store, Browser, Calculator
    ├── integration/ # compartilhamento Files ↔ Terminal (jsdom, App completo)
    └── smoke/       # teste de integração jsdom
```

## Desenvolvimento (máquina remota de build; não no PC do usuário)

```bash
npm ci             # instala a partir de https://registry.npmjs.org (lockfile oficial)
npm run dev        # desenvolvimento local do ambiente de build
npm run typecheck  # tsc -b --noEmit
npm run test       # 113 testes em 16 arquivos (unitários, componente, integração e smoke)
npm run build      # tsc -b && vite build — gera dist/ estático com assets relativos
npm run preview    # serve dist/ somente no ambiente de build (127.0.0.1:4173)
node qa/visual-check.mjs   # 29 verificações visuais/funcionais em Chromium real
node qa/integrity-check.mjs  # 33 verificações de compartilhamento, flush, falha, backup, isolamento
```

Requisito de build: Node.js 22. No navegador final não há necessidade de nenhum runtime.

## Modos de operação

1. **Modo local (sem configuração)**: entrada como visitante; dados no `localStorage`
   do navegador; perfeito para testar sem cadastrar nada.
2. **Modo nuvem (Firebase Spark gratuito)**: cadastrar os Secrets do repositório
   (`FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`,
   `FIREBASE_APP_ID` e, opcionalmente, `FIREBASE_STORAGE_BUCKET`,
   `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_MEASUREMENT_ID`) e publicar as regras
   de `firebase/firestore.rules`. O deploy gera `firebase-config.json` no build;
   nenhuma credencial privada vai para o repositório. Sem os Secrets, o site é
   publicado em modo local. Passo a passo em [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Publicação

O workflow `.github/workflows/deploy-pages.yml` instala com `npm ci`, gera a
configuração Firebase a partir dos Secrets, roda typecheck + build e publica `dist/`
em cada push na branch `main`. Detalhes, incluindo criação do repositório e do
Firebase, em [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Limitações conhecidas

- O quadro interno do Browser não executa scripts e sites com `X-Frame-Options`
  (Google, YouTube, GitHub, Wikipedia) abrem em nova aba.
- Modo local: dados ficam apenas no navegador; sem senha e sem sincronização entre aparelhos.
- Cotas do Firebase Spark se aplicam; o projeto nunca habilita cobrança.
- Modo local: `localStorage` tem ~5 MB por origem; ao encher, o indicador mostra
  "Não salvo" e o rascunho continua em memória para nova tentativa após liberar espaço.
- Files: upload de arquivo limitado a 2 milhões de caracteres (texto/data URL).
  Na nuvem, cada arquivo vai até 8 milhões de caracteres e é dividido em partes de
  ~400 mil caracteres; acima disso a gravação é recusada com aviso visível.
- O Terminal é sandbox por whitelist: não executa programas do sistema.

Licença MIT.
