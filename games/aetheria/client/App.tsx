/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { TitleScreen } from './components/TitleScreen.tsx';
import { GameView } from './components/GameView.tsx';

export default function App() {
  const [gameState, setGameState] = useState<'title' | 'playing'>(() => {
    // Check if ?autostart=1 is present in URL
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'playing';
      }
    }
    return 'title';
  });

  useEffect(() => {
    // Mirror game state to document.body.dataset.state as required by game craft guidelines
    document.body.dataset.state = gameState;
  }, [gameState]);

  const handleStartGame = () => {
    setGameState('playing');
    document.body.dataset.state = 'playing';
  };

  const handleReturnToTitle = () => {
    setGameState('title');
    document.body.dataset.state = 'title';
  };

  return (
    <main className="w-screen h-screen overflow-hidden bg-[#0a0c10]">
      {gameState === 'title' ? (
        <TitleScreen onStart={handleStartGame} />
      ) : (
        <GameView onReturnToTitle={handleReturnToTitle} />
      )}
    </main>
  );
}
