/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Production server: serves the built client (dist/) and the WebSocket
 * multiplayer relay on the same origin/port. Run with:
 *   npm run build && npm start
 */

import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachOnlineRelay } from './src/server/onlineRelay.ts';
import { GAME_CONFIG } from './src/config/game.config.ts';

const rootDirectory = dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const onlineRelay = attachOnlineRelay(httpServer);
const port = Number(process.env.PORT || GAME_CONFIG.server.port);

app.use(express.static(join(rootDirectory, 'dist')));
app.get('*', (_request, response) => {
  response.sendFile(join(rootDirectory, 'dist', 'index.html'));
});

httpServer.listen(port, '0.0.0.0', () => {
  console.log(`${GAME_CONFIG.game.name} server listening on port ${port}`);
});

const shutdown = () => {
  onlineRelay.close();
  httpServer.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
