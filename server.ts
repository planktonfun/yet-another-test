/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachOnlineRelay } from './src/server/onlineRelay.ts';

const rootDirectory = dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const onlineRelay = attachOnlineRelay(httpServer);
const port = Number(process.env.PORT || 3000);

app.use(express.static(join(rootDirectory, 'dist')));
app.get('*', (_request, response) => {
  response.sendFile(join(rootDirectory, 'dist', 'index.html'));
});

httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Aetheria server listening on port ${port}`);
});

const shutdown = () => {
  onlineRelay.close();
  httpServer.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
