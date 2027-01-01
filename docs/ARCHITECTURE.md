# Arquitetura — NEXUS OS 1.2.0

## 1. Princípios

1. **Tudo no navegador**: o usuário recebe apenas arquivos estáticos; não há backend
   próprio. Persistência e identidade usam serviços gratuitos gerenciados.
2. **Duas camadas de dados com mesma interface**: `StorageAdapter` (local vs Firestore)
   permite funcionar offline/local e crescer para a nuvem sem trocar os aplicativos.
3. **Segurança por padrão**: regras do Firestore negam tudo exceto a árvore do próprio
   usuário (`users/{uid}/data/*` e `users/{uid}/fs/meta/**`);
   o Terminal não executa shell; senhas nunca são lidas pelo código do front.
4. **Build separado do PC do usuário**: compilação em ambiente remoto/CI; o PC apenas
   abre o site.

## 2. Diagrama em camadas

```
┌──────────────────────────────────────────────────────────────┐
│ Camada de apresentação (React 19)                             │
│  desktop/        Desktop, Taskbar, StartMenu, Login, WindowFrame │
│  apps/*          Files, Notes, Calendar, Terminal, Settings…  │
└───────────────▲──────────────────────────────────────────────┘
                │ hooks e contextos
┌───────────────┴──────────────────────────────────────────────┐
│ Camada de núcleo (core/)                                      │
│  wm/        reducer + context do gerenciador de janelas       │
│  auth/      AuthService (Firebase Auth ou perfil local)       │
│  storage/   StorageService (store compartilhado) →           │
│             StorageAdapter: LocalAdapter | FirebaseAdapter   │
│  settings/  preferências persistidas + temas                  │
│  notify/    toasts                                              │
│  search/    índice de apps, notas e arquivos                  │
└───────────────▲──────────────────────────────────────────────┘
                │
┌───────────────┴──────────────────────────────────────────────┐
│ Persistência gratuita                                         │
│  localStorage (modo local)  |  Cloud Firestore (modo nuvem)  │
│  Auth: Firebase Email/Password                                │
└──────────────────────────────────────────────────────────────┘
 Hospedagem: GitHub Pages (arquivos estáticos em dist/)
 Build: Vite no GitHub Actions (sem servidor próprio)
```

## 3. Módulos e responsabilidades

| Módulo | Responsabilidade |
|---|---|
| `core/wm` | Estado das janelas (abrir, focar, minimizar, maximizar, mover, redimensionar, fechar) e z-order. |
| `core/auth` | Inicializa Firebase se `public/firebase-config.json` existir; senão, modo local. Expõe sessão única para o app. |
| `core/storage` | `StorageService` (um por sessão): store compartilhado por chave lógica com debounce, fila serializada de gravação, flush em saída de página, saúde de salvamento e backup/restauração. `LocalAdapter` usa chaves `nexus.v1:<uid>:<chave>`; `FirebaseAdapter` usa `users/{uid}/data/{chave}` e a árvore `users/{uid}/fs/meta/...`. `schema.ts` valida/normaliza cada chave; `fs-cloud.ts` divide arquivos em partes. |
| `core/usePersistedState` | Hook `[valor, set, pronto]` ligado ao store compartilhado (`useSyncExternalStore`); `useStorageHealth`, `StorageGate` (carregando/erro/redefinir) e `SaveIndicator` (barra de tarefas). |
| `core/settings` | Preferências (`theme`, `wallpaper`, `accent`, `iconSize`, `taskbarLabels`, `userName`) persistidas sob a chave `settings`. |
| `core/notify` | Fila de toasts com auto-dismiss. |
| `core/search` | Busca textual sobre apps, notas e arquivos com ranking simples de substring. |
| `apps/files` | Árvore virtual de nós (pastas/arquivos) com operações puras em `fs.service.ts`. |
| `apps/terminal` | `commands.ts` é whitelist pura e testável; `TerminalApp` só renderiza resultado. |
| `state/AppProvider` | Liga sessão → serviço de armazenamento e evita renderizar o desktop antes do storage estar pronto. |

## 4. Fluxo de inicialização

```
AppProvider
 ├─ AuthService.init()
 │   ├─ fetch ./firebase-config.json   (gerado no CI a partir de GitHub Secrets)
 │   │   ├─ existe válido → Firebase Auth (app nomeado "nexus-os") → sessão Firebase
 │   │   └─ ausente/inválido → restaura sessão local (localStorage)
 ├─ StorageService único por sessão (chave "modo:uid")
 │   ├─ FirebaseAdapter (nuvem) ou LocalAdapter (local); init() valida disponibilidade
 │   └─ cleanup: close() → flush do que estiver pendente antes de descartar
 └─ Shell: BootScreen → LoginScreen → Desktop (StorageGate por app aguarda as chaves)
```

Cada app usa `usePersistedState(chave, inicial)`. A chave é carregada **uma vez** no
`StorageService` e todos os componentes inscritos nela (ex.: Files e Terminal em
`fs.nodes`/`fs.cwd`) recebem o mesmo valor e as mesmas atualizações, inclusive as
originadas de outra aba (`storage` event → `applyExternal`, aplicado somente se não
houver alteração local pendente).

## 5. Modelo de dados por chave lógica

| Chave | Conteúdo |
|---|---|
| `settings` | Preferências de aparência e conta local. |
| `fs.nodes` | Árvore de arquivos virtual. |
| `notes.items` | Notas com tags/cores/pin. |
| `calendar.events` | Eventos da agenda. |
| `terminal.history` | Histórico do terminal. |
| `store.installed` | Atalhos visíveis na área de trabalho. |
| `fs.cwd` | Pasta atual dos Files/Terminal. |

No Firestore:

```
users/{uid}/data/<chave>                          { value, updatedAt } — chaves pequenas (≤ ~900 KB)
users/{uid}/fs/meta                               metadados da árvore (pastas + metadados dos arquivos, sem conteúdo)
users/{uid}/fs/meta/files/<nodeId>/parts/<indice> conteúdo de cada arquivo em partes de até 400.000 caracteres
```

`fs.nodes` nunca é gravado como um único documento: `fs-cloud.ts` planeja a diferença
contra o que já está na nuvem, grava em lotes de até 450 operações, só regrava as
partes alteradas e apaga partes excedentes/removidas. Arquivos acima de 8 milhões de
caracteres são recusados na nuvem com erro visível; o modo local não tem esse limite
(apenas a cota do `localStorage`).

## 5.1 Persistência: estado compartilhado e gravação confiável

| Aspecto | Implementação |
|---|---|
| Estado compartilhado | `StorageService` mantém um registro por chave (`loaded`, `value`, `rev`, `savedRev`, `subs`). `stage` sempre aplica atualizações funcionais sobre o valor mais recente; nunca há cópia por componente. |
| Antes de carregar | `stage` é recusado enquanto a chave não foi lida (evita sobrescrever dados reais com o valor inicial). Apps ficam atrás do `StorageGate`. |
| Debounce | Timer de 250 ms vive no serviço, não no componente → fechar a janela não cancela a gravação. |
| Concorrência | Gravações da mesma chave são encadeadas (`chain`); a próxima só começa após a anterior terminar, e o valor gravado é sempre o mais recente. |
| Fechamento/navegação | `pagehide`, `beforeunload` e `visibilitychange` disparam `flush()`; `close()` (logout/troca de sessão) também. `whenSaved(chave)` resolve só após confirmação real do adapter ou rejeita com o erro. |
| Falhas | Erros viram `StorageError` com código (`quota`, `unavailable`, `denied`, `corrupt`, `offline`, `too-large`, `invalid`, `not-ready`). O valor editado permanece em memória, o indicador fica "Não salvo", um toast avisa e o painel oferece "Tentar novamente" ou "Redefinir" (leitura). |
| Integridade | `schema.ts` valida e repara cada chave (ex.: fs sem raiz, ciclos, ids duplicados; eventos sem data válida) e `LocalAdapter` trata JSON inválido como `corrupt` preservando o texto original. |
| Backup | `createBackup()` grava o pendente, valida cada conjunto e devolve envelope `nexus-os-backup` v2; `restoreBackup()` valida tudo antes, substitui o conjunto de chaves conhecidas e faz rollback se alguma escrita falhar. |

## 6. Decisões técnicas

- **React.lazy por app**: cada aplicativo vira um chunk separado; o shell inicial é leve.
- **Firebase importado dinamicamente**: sem configuração, o SDK Firebase nem é baixado.
- **`base: './'` no Vite**: o site funciona em qualquer subcaminho do GitHub Pages sem configurar nome de repositório.
- **Sem rotas de URL**: o "SO" é um único SPA; janelas são estado local, permitindo múltiplos apps abertos simultaneamente.
- **CSS com variáveis por tema**: troca de tema muda apenas `data-theme` e `--accent`.

## 7. Cotas dos serviços gratuitos (verificar no console no momento da implantação)

| Serviço | Cota gratuita típica (Spark/Pessoal) | Uso do NEXUS OS |
|---|---|---|
| GitHub Pages | Site público estático; builds em Actions gratuitos para repositórios públicos | `dist/` publicado pelo workflow |
| Firebase Spark — Auth | Cadastro e login por e-mail/senha sem custo | Contas e recuperação |
| Firebase Spark — Firestore | ~1 GiB de armazenamento; 50 mil leituras, 20 mil escritas e 20 mil exclusões por dia | Um documento por chave pequena, um `fs/meta` e partes por arquivo grande; só as partes alteradas são regravadas |

O projeto **não** ativa faturamento em nenhum serviço; se a cota for ultrapassada,
o aplicativo degrada para o modo local em vez de cobrar.
