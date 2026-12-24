import crypto from 'node:crypto';
import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

const HEARTBEAT_INTERVAL_MS = 30_000;

function getClientId(req) {
  const url = new URL(req.url, 'http://localhost');
  return url.searchParams.get('clientId') || crypto.randomUUID();
}

function broadcast(wss, payload) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

export function createServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', websocket: '/api/ws' }));
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/api/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.clientId = getClientId(req);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;

      let text = raw.toString();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }

      // Permite um "ping" lógico via JSON, além do ping/pong nativo do WebSocket.
      if (parsed && parsed.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }

      broadcast(wss, {
        type: 'message',
        from: ws.clientId,
        payload: parsed ?? text,
        clients: wss.clients.size,
      });
    });

    ws.send(
      JSON.stringify({
        type: 'welcome',
        clientId: ws.clientId,
        clients: wss.clients.size,
        message: 'Conectado ao Hall Socket Server',
      }),
    );

    broadcast(wss, { type: 'presence', clients: wss.clients.size });

    ws.on('close', () => {
      broadcast(wss, { type: 'presence', clients: wss.clients.size });
    });
  });

  // Heartbeat: derruba conexões mortas (importante em funções serverless).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  server.on('close', () => {
    clearInterval(heartbeat);
    wss.close();
  });

  return server;
}
