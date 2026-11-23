/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ServerEvent } from '../shared/protocol/schema.ts';

/** The fields every stored event carries. */
export interface StoredEvent {
  eventId: number;
  timestamp: number;
}

/**
 * Immutable Append-Only Event Store
 * All state mutations in the game are permanently committed as timestamped events.
 * Generic over the event type so other games can reuse it (defaults to the template's ServerEvent).
 */
export class EventStore<E extends StoredEvent = ServerEvent> {
  private events: E[] = [];
  private eventIds = new Set<number>();
  private nextEventId = 1;
  private listeners: ((event: E) => void)[] = [];

  public append(partialEvent: Omit<E, 'eventId' | 'timestamp'> & { timestamp?: number }): E {
    const event = {
      ...partialEvent,
      eventId: this.nextEventId++,
      timestamp: partialEvent.timestamp ?? Date.now(),
    } as unknown as E;

    this.events.push(event);
    this.eventIds.add(event.eventId);

    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('Event listener error:', err);
      }
    }

    return event;
  }

  public getAllEvents(): E[] {
    return [...this.events];
  }

  public getEventsSince(lastEventId: number): E[] {
    return this.events.filter((e) => e.eventId > lastEventId);
  }

  public import(event: E): boolean {
    if (this.eventIds.has(event.eventId)) return false;
    this.events.push(event);
    this.eventIds.add(event.eventId);
    this.events.sort((a, b) => a.timestamp - b.timestamp || a.eventId - b.eventId);
    this.nextEventId = Math.max(this.nextEventId, event.eventId + 1);
    return true;
  }

  public importMany(events: E[]): E[] {
    const imported: E[] = [];
    for (const event of events) {
      if (this.eventIds.has(event.eventId)) continue;
      this.eventIds.add(event.eventId);
      imported.push(event);
      this.nextEventId = Math.max(this.nextEventId, event.eventId + 1);
    }
    if (imported.length > 0) {
      this.events.push(...imported);
      this.events.sort((a, b) => a.timestamp - b.timestamp || a.eventId - b.eventId);
    }
    return imported;
  }

  /** Continue numbering after `lastEventId` (e.g. after restoring a state snapshot). */
  public resumeAfter(lastEventId: number): void {
    this.nextEventId = Math.max(this.nextEventId, lastEventId + 1);
  }

  /** Forget events up to and including `eventId` once a snapshot covers them (bounded memory). */
  public dropThrough(eventId: number): void {
    const kept = this.events.filter((e) => e.eventId > eventId);
    if (kept.length === this.events.length) return;
    this.events = kept;
    this.eventIds = new Set(kept.map((e) => e.eventId));
  }

  public subscribe(listener: (event: E) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public clear(): void {
    this.events = [];
    this.eventIds.clear();
    this.nextEventId = 1;
  }

  public get count(): number {
    return this.events.length;
  }
}
