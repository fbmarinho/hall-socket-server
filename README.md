# Hall Socket Server

Servidor WebSocket em Node.js (`ws`) feito para rodar em Vercel Functions (Fluid compute).

## Estrutura

- `lib/ws.js` — cria o servidor HTTP + `WebSocketServer` (lógica compartilhada)
- `api/ws.js` — entrypoint da Vercel Functions (`/api/ws`)
- `server.js` — servidor local (`node server.js`)
- `public/index.html` — cliente de teste
- `vercel.json` — `maxDuration` da função

## Rodando localmente

```bash
npm install
npm start        # ws://localhost:3000/api/ws
```

Para testar com o cliente web completo (estático + WebSocket):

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
- Endpoint: `wss://<seu-projeto>.vercel.app/api/ws`

## Protocolo

Conecte em `wss://<host>/api/ws` (opcionalmente `?clientId=alice`).

Mensagens trafegam em texto/JSON:

| Direção | Exemplo | Descrição |
| --- | --- | --- |
| server → client | `{"type":"welcome","clientId":"...","clients":2}` | Enviada ao conectar |
| server → client | `{"type":"presence","clients":2}` | Contagem de clientes conectados |
| client → server | `{"type":"ping"}` | Server responde `{"type":"pong"}` |
| client → server | `"olá"` ou `{"type":"chat","text":"oi"}` | Broadcast para todos os clientes: `{"type":"message","from":"alice","payload":...,"clients":N}` |

## Limitações da Vercel (importante)

- Cada conexão fica presa a **uma instância** da função e é encerrada quando a função atinge `maxDuration` (configurado em 300s). O cliente **deve reconectar** (o `public/index.html` já faz reconexão com backoff).
- Broadcast só alcança clientes conectados na **mesma instância**. Para estado compartilhado entre instâncias (salas, histórico, presença global), use um store externo como Upstash Redis (Pub/Sub ou Streams).
- Use exatamente o path `/api/ws`.
