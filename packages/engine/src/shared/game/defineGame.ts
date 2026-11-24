/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * defineGame: turns a GameDefinition into a runnable Game (merged rule tables + codec) and
 * refuses definitions that would break the realm. validateGame lists the problems.
 */

import { buildProtocol, protocolExtensionProblems } from '../protocol/schema.ts';
import { createCodec } from '../protocol/protobufCodec.ts';
import { core } from '../rules/core.ts';
import type { CommandRule, EventRule, Game, GameDefinition, RealmMap, TickContext } from './types.ts';
import type { Entity } from '../ecs/types.ts';

export function defineGame<W = unknown, M extends RealmMap = RealmMap>(definition: GameDefinition<W, M>): Game<W, M> {
  const commands: Record<string, CommandRule<W, M>> = {};
  const events: Record<string, EventRule<W, M>> = {};
  const finalizers: Array<(entity: Entity, now: number) => void> = [];
  const ticks: Array<(ctx: TickContext<W, M>) => void> = [];
  const definedBy = new Map<string, string>();

  for (const mod of [core(), ...definition.modules]) {
    const overrides = new Set(mod.overrides ?? []);
    const merge = <R>(kind: 'command' | 'event', table: Record<string, R>, rules: Record<string, R> | undefined) => {
      for (const [type, rule] of Object.entries(rules ?? {})) {
        const key = `${kind}:${type}`;
        const previous = definedBy.get(key);
        if (previous && !overrides.has(type)) {
          throw new Error(`Module "${mod.name}" redefines ${kind} "${type}" from module "${previous}" (list it in overrides to replace it)`);
        }
        table[type] = rule;
        definedBy.set(key, mod.name);
      }
    };
    for (const type of overrides) {
      if (!definedBy.has(`command:${type}`) && !definedBy.has(`event:${type}`)) {
        throw new Error(`Module "${mod.name}" overrides "${type}", but no earlier module defines it`);
      }
    }
    merge('command', commands, mod.commands);
    merge('event', events, mod.events);
    if (mod.finalize) finalizers.push(mod.finalize);
    if (mod.tick) ticks.push(mod.tick);
  }

  const confirmations: Record<string, string> = {};
  for (const [type, rule] of Object.entries(commands)) {
    if (rule.confirmedBy) confirmations[rule.confirmedBy] = type;
  }

  const game = { ...definition, commands, events, finalizers, ticks, confirmations } as Game<W, M>;
  // validate everything first (the protocol included), then build the codec
  const problems = validateGame(game);
  if (problems.length) {
    throw new Error(`Game "${definition.config?.game?.slug ?? '?'}" is not valid:\n  ${problems.join('\n  ')}`);
  }
  game.codec = createCodec(buildProtocol(definition.protocol));
  return game;
}

/** Everything wrong with a game (empty when it can run). */
export function validateGame(game: Game<any, any>): string[] {
  const problems: string[] = [];
  const config = game.config;
  const isText = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

  if (!isText(config?.game?.name)) problems.push('config.game.name is missing');
  if (!isText(config?.game?.slug)) problems.push('config.game.slug is missing');
  if (!isText(config?.netcode?.defaultRoom)) problems.push('config.netcode.defaultRoom is missing: every player must join one realm automatically');
  if (!isText(config?.netcode?.channelPrefix)) problems.push('config.netcode.channelPrefix is missing');
  else if (!/^[a-zA-Z0-9_-]+$/.test(config.netcode.channelPrefix)) problems.push('config.netcode.channelPrefix may only use letters, digits, "_" and "-"');
  if (!Number.isFinite(config?.player?.startX) || !Number.isFinite(config?.player?.startY)) problems.push('config.player.startX / startY are missing');

  problems.push(...protocolExtensionProblems(game.protocol));

  for (const [type, rule] of Object.entries(game.commands)) {
    if (typeof rule.commit !== 'function') problems.push(`command "${type}" has no commit rule`);
    for (const evt of [...(rule.emits ?? []), ...(rule.confirmedBy ? [rule.confirmedBy] : [])]) {
      if (!game.events[evt]) problems.push(`command "${type}" commits "${evt}", which has no event rule`);
    }
  }

  const initial = game.initialEntities();
  if (!initial.length || initial[0].id !== 1) problems.push('initialEntities()[0] must be the player template with id 1');

  return problems;
}
