import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { gameViteConfig } from '../../scripts/vite-game.ts';
import { GAME_CONFIG } from './game.config.ts';

export default gameViteConfig(new URL('.', import.meta.url), GAME_CONFIG, { plugins: [react(), tailwindcss()] });
