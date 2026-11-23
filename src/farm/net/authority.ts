/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * FarmAuthority — the farm's counterpart of the template's StatelessServerEngine.
 * Every peer holds one. On the realm leader it is authoritative: it validates a
 * command against the current state, commits it to the append-only EventStore as
 * a timestamped, seeded event and lets the session broadcast it. On every other
 * peer it is a replica that applies the leader's events in order, so all peers
 * fold the same events into the same farm.
 */

import { EventStore } from '../../server/eventStore.ts';
import { applyCommand } from '../sim/rules.js';
import { makeRng } from '../game/util.js';
import { eventToCommand, type FarmCommand, type FarmEvent } from './codec.ts';

export type Fx = { k: string; [key: string]: unknown };
export type ApplyResult = { ok: boolean; reason?: string; fx?: Fx[] };

export function randomSeed(): number {
  const a = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(a);
  else a[0] = Math.floor(Math.random() * 0x1_0000_0000);
  return a[0] || 1;
}

export class FarmAuthority {
  public readonly store = new EventStore<FarmEvent>();
  public state: any;
  public cfg: any;

  constructor(cfg: any, state: any) {
    this.cfg = cfg;
    this.state = state;
    this.store.resumeAfter(state.lastEventId || 0);
  }

  /** Leader only: validate and commit. The state is mutated only when the command succeeds. */
  public execute(cmd: FarmCommand, now: number): ApplyResult & { event?: FarmEvent } {
    const seed = randomSeed();
    const result = applyCommand(this.state, cmd, {
      cfg: this.cfg, now, rng: makeRng(seed), authority: true, checkReach: cmd.type !== 'end_day',
    }) as ApplyResult;
    if (!result.ok) return result;
    const { t: _clientTime, ...fields } = cmd;
    const event = this.store.append({ ...fields, seed, timestamp: now } as Omit<FarmEvent, 'eventId' | 'timestamp'> & { timestamp: number });
    this.state.lastEventId = event.eventId;
    return { ...result, event };
  }

  /** Replica: apply the leader's next event. Events must arrive in eventId order. */
  public apply(evt: FarmEvent): { status: 'applied' | 'duplicate' | 'gap' | 'diverged'; fx?: Fx[]; reason?: string } {
    if (evt.eventId <= this.state.lastEventId) return { status: 'duplicate' };
    if (evt.eventId !== this.state.lastEventId + 1) return { status: 'gap' };
    const result = applyCommand(this.state, eventToCommand(evt), {
      cfg: this.cfg, now: evt.timestamp, rng: makeRng(evt.seed || 1), authority: false,
    }) as ApplyResult;
    this.store.import(evt);
    this.state.lastEventId = evt.eventId;
    return result.ok ? { status: 'applied', fx: result.fx } : { status: 'diverged', reason: result.reason };
  }

  /** Replace the whole state (sync snapshot or a loaded save); numbering continues from it. */
  public load(state: any): void {
    this.state = state;
    this.store.clear();
    this.store.resumeAfter(state.lastEventId || 0);
  }
}
