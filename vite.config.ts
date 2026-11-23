import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { Server } from 'node:http';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { attachOnlineRelay } from './src/server/onlineRelay.ts';
import { GAME_CONFIG } from './src/config/game.config.ts';

const onlineRelayPlugin: Plugin = {
  name: `${GAME_CONFIG.netcode.channelPrefix}-online-relay`,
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

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), onlineRelayPlugin],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        // the MMORPG client and the Sunpatch Acres co-op farm (farm.html)
        input: {
          main: path.resolve(import.meta.dirname, 'index.html'),
          farm: path.resolve(import.meta.dirname, 'farm.html'),
        },
      },
    },
    server: {
      port: GAME_CONFIG.server.port,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
