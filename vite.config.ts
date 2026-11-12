import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { Server } from 'node:http';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { attachOnlineRelay } from './src/server/onlineRelay.ts';

const onlineRelayPlugin: Plugin = {
  name: 'aetheria-online-relay',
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
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
