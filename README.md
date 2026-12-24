# Hall Socket Server

Servidor WebSocket em Node.js (`ws`) feito para rodar em Vercel Functions (Fluid compute).

## Estrutura

- `lib/ws.js` — cria o servidor HTTP + `WebSocketServer` (lógica compartilhada)
- `api/ws.js` — entrypoint da Vercel Functions (`/api/ws`)
- `server.js` — servidor local (`node server.js`)
- `public/chat.html` — chat básico (nome, histórico e contagem de online)
- `public/client.html` — cliente de teste completo (conexão, envio, log, reconexão)
- `vercel.json` — `maxDuration` da função

## Rodando localmente

```bash
npm install
npm start        # ws://localhost:3000/api/ws + cliente em http://localhost:3000/client.html
```

Abra `http://localhost:3000/client.html` no navegador e clique em **Conectar**. Em produção (Vercel), o cliente fica em `https://<seu-projeto>.vercel.app/client.html` e já aponta para `wss://<host>/api/ws`.

Para testar com o cliente web completo (estático + WebSocket) via CLI da Vercel:

```bash
npm run dev      # vercel dev -> http://localhost:3000
```

## Deploy na Vercel

```bash
npx vercel        # preview
npx vercel --prod # produção
```

Requisitos:

- Projeto criado na Vercel com **Fluid compute** habilitado (padrão em projetos novos; em projetos antigos, ative em *Settings → Functions*).
- Endpoint em produção: `wss://hall-socket-server.vercel.app/api/ws`
- Cliente de teste em produção: `https://hall-socket-server.vercel.app/client.html`

## Protocolo

Conecte em `wss://<host>/api/ws` (opcionalmente `?clientId=alice`).

Mensagens trafegam em texto/JSON:

| Direção | Exemplo | Descrição |
| --- | --- | --- |
| server → client | `{"type":"welcome","clientId":"...","clients":2}` | Enviada ao conectar |
| server → client | `{"type":"presence","clients":2,"users":["alice","bob"]}` | Contagem e nomes de quem está na sala |
| client → server | `{"type":"ping"}` | Server responde `{"type":"pong"}` |
| client → server | `{"type":"chat","text":"oi","clientMsgId":"opcional"}` | Chat: valida e faz broadcast de `{"type":"chat","id":"...","from":"alice","text":"oi","ts":...,"clientMsgId":"..."}` (o `clientMsgId` volta no eco para o cliente reconciliar o envio otimista) |
| server → client | `{"type":"history","messages":[...]}` | Últimas 50 mensagens de chat ao conectar |
| server → client | `{"type":"error","message":"..."}` | Ex.: mensagem vazia ou acima de 2000 caracteres |
| client → server | `"olá"` ou outro JSON | Broadcast genérico: `{"type":"message","from":"alice","payload":...,"clients":N}` |

## Limitações da Vercel (importante)

- Cada conexão fica presa a **uma instância** da função e é encerrada quando a função atinge `maxDuration` (configurado em 300s). O cliente **deve reconectar** (o `public/index.html` já faz reconexão com backoff).
- Broadcast e histórico do chat ficam **em memória de cada instância**. Clientes conectados em instâncias diferentes não se veem e o histórico se perde em cold start/redeploy. Para chat consistente em produção, use Upstash Redis (Pub/Sub + Streams).
- Use exatamente o path `/api/ws`.
