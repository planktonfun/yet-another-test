/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The Vite config every game uses: the game's folder is the root, its build goes to
 * dist/<game>, and the dev / preview server hosts the engine's WebSocket relay.
 *
 *   // games/<slug>/vite.config.ts
 *   export default gameViteConfig(new URL('.', import.meta.url), GAME_CONFIG, { plugins: [...] });
 */
import { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Plugin, type PluginOption, type UserConfig } from 'vite';
import { attachOnlineRelay } from '../packages/engine/src/relay.ts';

export interface GameViteOptions {
  /** Extra Vite plugins the game's client needs (e.g. React). */
  plugins?: PluginOption[];
}

interface GameConfigLike {
  game: { slug: string };
  netcode: { channelPrefix: string };
  server?: { port?: number };
}

export function gameViteConfig(gameDirUrl: URL, config: GameConfigLike, options: GameViteOptions = {}): UserConfig {
  const gameDir = fileURLToPath(gameDirUrl);
  const relay: Plugin = {
    name: `${config.netcode.channelPrefix}-online-relay`,
    configureServer(server) {
      return () => {
        if (!(server.httpServer instanceof Server)) throw new Error('Vite HTTP server is unavailable for the online realm');
        attachOnlineRelay(server.httpServer);
      };
    },
    configurePreviewServer(server) {
      if (!(server.httpServer instanceof Server)) throw new Error('Vite preview server is unavailable for the online realm');
      attachOnlineRelay(server.httpServer);
    },
  };
  return {
    root: gameDir,
    plugins: [...(options.plugins ?? []), relay],
    server: {
      port: config.server?.port ?? 3000,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      outDir: path.resolve(gameDir, '../../dist', path.basename(gameDir)),
      emptyOutDir: true,
    },
  };
}
