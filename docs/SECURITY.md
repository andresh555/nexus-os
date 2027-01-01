# Segurança — NEXUS OS 1.2.0

## Resumo

O sistema não expõe credenciais administrativas, não executa código arbitrário no
computador do usuário e isola os dados por conta. As senhas jamais transitam pelo
código do frontend: quem as valida é o Firebase Authentication.

## Ameaças e mitigações

| Ameaça | Mitigação implementada |
|---|---|
| Chaves privadas ou admin SDK no repositório | O cliente Firebase usa apenas configuração pública (`apiKey`, etc.), que é exposta por design do Firebase. Nenhum SDK de admin existe no front. `public/firebase-config.json` está no `.gitignore`. |
| Um usuário ler/dados de outro no Firestore | Regras em `firebase/firestore.rules` com `isOwner(uid)` (`request.auth != null && request.auth.uid == uid`): permitem apenas `users/{uid}/data/{key}`, `users/{uid}/fs/meta` e `users/{uid}/fs/meta/files/{nodeId}/parts/{partId}`; todo o restante é `if false`. |
| Todos os arquivos de um usuário num único documento | O Firestore guarda só metadados em `fs/meta`; o conteúdo de cada arquivo é dividido em partes de até 400 mil caracteres em documentos próprios, com as mesmas regras de dono. |
| Credenciais privadas no deploy | O workflow lê `FIREBASE_*` apenas de **GitHub Secrets** e grava somente a configuração pública do cliente web. Nenhuma service account, chave privada ou token administrativo do Firebase é usada. Sem Secrets, o site publica em modo local. `public/firebase-config.json` continua no `.gitignore`. |
| Perda silenciosa de dados / gravações concorrentes | `StorageService` único por sessão: estado compartilhado entre janelas, fila de gravação serializada por chave, debounce com timer no serviço (não no componente), flush em `pagehide`/`beforeunload`/`visibilitychange`, indicador "Salvo / Salvando… / Não salvo", aviso em toast, detalhe por conjunto e "Tentar novamente". Falha nunca é descartada em silêncio. |
| Dado corrompido ou backup malicioso | Leitura valida o JSON e o esquema por chave; dado ilegível é preservado e mostrado em erro com opção de redefinir apenas aquele conjunto. Importação valida tudo antes de gravar, ignora chaves desconhecidas/perigosas (`__proto__` etc.) e faz rollback em falha parcial. |
| Vazamento de senhas | Senhas são enviadas diretamente ao Firebase Auth; o código local nunca armazena, loga ou reenvia senha. Modo local não possui senha. |
| Terminal execução arbitrária | Whitelist em `src/apps/terminal/commands.ts`; operadores `; & | \` $ < > \` rejeitados; sem `eval`, `Function`, `spawn`, `fetch` ou acesso a FS do sistema. Os comandos atuam só na árvore virtual. |
| Upload malicioso | Arquivos são lidos no navegador como texto ou data URL; nunca executados. Downloads geram Blob do próprio conteúdo do usuário. |
| XSS por dados do app | React escapa todo texto renderizado; não há `innerHTML` com conteúdo de usuário. O iframe do Browser usa `sandbox=""` (sem scripts). |
| Persistência local indevida por múltiplos perfis | `LocalAdapter` usa namespace `nexus.v1:<uid>:<chave>`; o perfil local só restaura a si próprio e a troca de sessão recria o `StorageService`. |
| Dependências sem trava ou de espelho não oficial | `package-lock.json` com as 290 URLs `resolved` em `https://registry.npmjs.org`; `.npmrc` fixa `registry=https://registry.npmjs.org/` e `replace-registry-host=always`; builds de CI usam `npm ci`. |
| Serviço pago ativado por engano | Nenhuma chamada a billing; documenta-se o plano Spark. Se a cota acabar, o app continua no modo local em vez de cobrar. |

## Regras de acesso (publicar no Firestore)

O arquivo completo está em `firebase/firestore.rules`:

```rules
service cloud.firestore {
  match /databases/{database}/documents {
    function isOwner(uid) {
      return request.auth != null && request.auth.uid == uid;
    }
    match /users/{uid}/data/{key} {
      allow read, write: if isOwner(uid);
    }
    match /users/{uid}/fs/meta {
      allow read, write: if isOwner(uid);
    }
    match /users/{uid}/fs/meta/files/{nodeId}/parts/{partId} {
      allow read, write: if isOwner(uid);
    }
    match /{document=**} { allow read, write: if false; }
  }
}
```

## Verificações automáticas (Estabilização 1.2.0)

- **Varredura de fontes**: nenhum `eval(`, `new Function`, `innerHTML`,
  `dangerouslySetInnerHTML`, `document.write`, `exec` ou `WebSocket` em `src/`.
- **Segredos**: `public/firebase-config.json` está no `.gitignore` e é apagado pelo
  script quando os Secrets não existem; `public/firebase-config.example.json` só tem
  placeholders; o workflow só referencia `${{ secrets.FIREBASE_* }}`; nenhuma chave
  privada, service account ou token do GitHub aparece no repositório.
- **Isolamento local**: testes de `LocalAdapter`, de `StorageService`
  (`service.integrity.test.ts`, `backup.test.ts`: serviços de UIDs diferentes não
  compartilham estado) e do integração no navegador (outro usuário local não vê
  `Projetos`/`Falha` do primeiro) provam o namespace `nexus.v1:<uid>:<chave>`.
- **Isolamento na nuvem (unidade)**: `firebase.adapter.test.ts` confere que todos os
  caminhos ficam sob `users/uid-1/` e nenhum sob `users/outro-uid/`, que as regras
  de caminho do SDK são respeitadas e que `fs.nodes` não existe em `data/`.
- **Terminal**: 15 testes cobrem whitelist e rejeição de `;`, `&`, `|`, backtick,
  `$()`, `>`, `<`, `\`; comandos atuam apenas na árvore virtual; `rm /` e `rm` de
  raiz são bloqueados.
- **Backup**: 11 testes em `backup.test.ts` (envelope v2, flush antes de exportar,
  corrompido excluído com aviso, round-trip, semântica de substituição, rollback em
  falha no meio da escrita, entradas desconhecidas/protótipo ignoradas).
- **Corrupção e cota**: `local.adapter.test.ts`, `service.integrity.test.ts`,
  `schema.test.ts` e o roteiro de navegador `qa/integrity-check.mjs` cobrem JSON
  inválido preservado, gate de erro, redefinição por conjunto e falha de cota visível
  com nova tentativa.
- **Regras Firestore**: estáticas e revisadas; a validação com dois usuários reais
  depende do projeto Firebase (item pendente abaixo).

## Lista de verificação antes de publicar

- [x] `public/firebase-config.json` NÃO está commitado (`.gitignore` + `git ls-files`).
- [x] Nenhum arquivo fonte contém segredo real (apenas placeholders no exemplo).
- [ ] Regras publicadas e testadas com dois usuários diferentes (depende do projeto Firebase).
- [x] Secrets `FIREBASE_*` só existem no GitHub Secrets; config do cliente gerada no CI.
- [x] Nenhum caminho do Firestore fora de `users/{uid}/...` é usado pelo adaptador.
- [x] O Terminal rejeita comandos fora da whitelist (15 testes automatizados).
- [x] Sem `eval`/`innerHTML`; iframe do Browser com `sandbox=""`.
- [x] Não há botões de cobrança, não há SDK pagos, não há cartão cadastrado.

## Limite aceitável

A configuração pública do Firebase contém a `apiKey` do cliente. Isso é normal e
seguro quando protegido por Auth + regras do Firestore; ela não autentica chamadas
administrativas e não libera leitura dos dados sem o `uid` da sessão.
