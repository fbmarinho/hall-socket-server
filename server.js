import { createServer } from './lib/ws.js';

const port = Number(process.env.PORT) || 3000;
const server = createServer();

server.listen(port, () => {
  console.log(`Hall Socket Server ouvindo em ws://localhost:${port}/api/ws`);
  console.log(`Chat de teste: http://localhost:${port}/`);
});
