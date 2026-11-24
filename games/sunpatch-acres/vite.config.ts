import { gameViteConfig } from '../../scripts/vite-game.ts';
import { GAME_CONFIG } from './game.config.ts';

export default gameViteConfig(new URL('.', import.meta.url), GAME_CONFIG);
