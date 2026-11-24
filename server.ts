/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Production server for one game: serves its built client (dist/<game>/) and the engine's
 * WebSocket relay on the same origin/port. Run with:
 *   npm run build:<game> && npx tsx server.ts <game>
 */

import 'dotenv/config';
import express from 'express';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachOnlineRelay } from './packages/engine/src/relay.ts';

const rootDirectory = dirname(fileURLToPath(import.meta.url));
const game = process.argv[2] || process.env.GAME || 'sunpatch-acres';
const gameDirectory = join(rootDirectory, 'games', game);
const distDirectory = join(rootDirectory, 'dist', game);
if (!existsSync(gameDirectory)) throw new Error(`No game named "${game}" in games/`);
if (!existsSync(distDirectory)) throw new Error(`Build it first: npm run build (dist/${game} is missing)`);
const { GAME_CONFIG } = await import(join(gameDirectory, 'game.config.ts'));

const app = express();
const httpServer = createServer(app);
const onlineRelay = attachOnlineRelay(httpServer);
const port = Number(process.env.PORT || GAME_CONFIG.server?.port || 3000);

app.use(express.static(distDirectory));
app.get('*', (_request, response) => {
  response.sendFile(join(distDirectory, 'index.html'));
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
