import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_HISTORY = 50;
const MAX_CHAT_LENGTH = 2000;
const ALLOWED_FONTS = new Set(['default', 'serif', 'mono', 'cursive']);
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function sanitizeReply(reply) {
  if (!reply || typeof reply !== 'object') return undefined;
  const from = typeof reply.from === 'string' ? reply.from.trim().slice(0, 24) : '';
  const text = typeof reply.text === 'string' ? reply.text.trim().slice(0, 200) : '';
  if (!from && !text) return undefined;
  const clean = { from, text };
  if (typeof reply.id === 'string' && reply.id.length > 0 && reply.id.length <= 64) clean.id = reply.id;
  return clean;
}

function sanitizeStyle(style) {
  if (!style || typeof style !== 'object') return undefined;
  const clean = {};
  if (typeof style.color === 'string' && COLOR_RE.test(style.color)) clean.color = style.color.toLowerCase();
  if (typeof style.bg === 'string' && COLOR_RE.test(style.bg)) clean.bg = style.bg.toLowerCase();
  const size = Number(style.size);
  if (Number.isFinite(size)) clean.size = Math.min(14, Math.max(8, Math.round(size)));
  if (typeof style.font === 'string' && ALLOWED_FONTS.has(style.font)) clean.font = style.font;
  return Object.keys(clean).length > 0 ? clean : undefined;
}
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return false;
  }
  try {
    const body = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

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

function broadcastPresence(wss) {
  const connected = [...wss.clients].filter((client) => client.readyState === WebSocket.OPEN);
  const sortByName = (a, b) => a.localeCompare(b, 'pt-BR');
  const users = connected.map((client) => client.clientId).sort(sortByName);
  const profiles = connected
    .map((client) => ({ name: client.clientId, style: client.style }))
    .sort((a, b) => sortByName(a.name, b.name));
  broadcast(wss, { type: 'presence', clients: wss.clients.size, users, profiles });
}

export function createServer() {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && (await serveStatic(req, res, pathname))) {
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', websocket: '/api/ws', chat: '/index.html', conncheck: '/conncheck.html' }));
  });

  const wss = new WebSocketServer({ noServer: true });
  const history = [];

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
    ws.style = undefined;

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

      // Perfil: { type: "profile", style: {...} } — estilo exibido na lista de presentes.
      if (parsed && parsed.type === 'profile') {
        const nextStyle = sanitizeStyle(parsed.style);
        if (JSON.stringify(nextStyle) !== JSON.stringify(ws.style)) {
          ws.style = nextStyle;
          broadcastPresence(wss);
        }
        return;
      }

      // Chat básico: { type: "chat", text: "..." }
      if (parsed && parsed.type === 'chat') {
        const textValue = typeof parsed.text === 'string' ? parsed.text.trim() : '';
        if (!textValue) {
          ws.send(JSON.stringify({ type: 'error', message: 'Mensagem vazia' }));
          return;
        }
        if (textValue.length > MAX_CHAT_LENGTH) {
          ws.send(JSON.stringify({ type: 'error', message: `Mensagem muito longa (máx. ${MAX_CHAT_LENGTH} caracteres)` }));
          return;
        }
        const chatMessage = {
          type: 'chat',
          id: crypto.randomUUID(),
          from: ws.clientId,
          text: textValue,
          ts: Date.now(),
        };
        // Eco do id gerado pelo cliente para confirmação/otimização no cliente.
        if (typeof parsed.clientMsgId === 'string' && parsed.clientMsgId) {
          chatMessage.clientMsgId = parsed.clientMsgId.slice(0, 64);
        }
        const style = sanitizeStyle(parsed.style);
        if (style) {
          chatMessage.style = style;
          if (JSON.stringify(style) !== JSON.stringify(ws.style)) {
            ws.style = style;
            broadcastPresence(wss);
          }
        }
        const replyTo = sanitizeReply(parsed.replyTo);
        if (replyTo) chatMessage.replyTo = replyTo;
        history.push(chatMessage);
        if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
        broadcast(wss, chatMessage);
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

    ws.send(JSON.stringify({ type: 'history', messages: history }));

    broadcastPresence(wss);

    ws.on('close', () => {
      broadcastPresence(wss);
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
