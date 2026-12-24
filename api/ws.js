import { createServer } from '../lib/ws.js';

// A Vercel assume o listen() deste servidor HTTP e faz o upgrade do WebSocket.
export default createServer();

export const config = {
  maxDuration: 300,
};
