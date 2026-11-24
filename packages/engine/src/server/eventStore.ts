/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ServerEvent } from '../shared/protocol/schema.ts';

/**
 * Immutable Append-Only Event Store
 * All state mutations in the game are permanently committed as timestamped events.
 */
export class EventStore {
  private events: ServerEvent[] = [];
  private eventIds = new Set<number>();
  private nextEventId = 1;
  private listeners: ((event: ServerEvent) => void)[] = [];

  public append(partialEvent: Omit<ServerEvent, 'eventId' | 'timestamp'> & { timestamp?: number }): ServerEvent {
    const event: ServerEvent = {
      ...partialEvent,
      eventId: this.nextEventId++,
      timestamp: partialEvent.timestamp ?? Date.now(),
    };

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

  public getAllEvents(): ServerEvent[] {
    return [...this.events];
  }

  public getEventsSince(lastEventId: number): ServerEvent[] {
    return this.events.filter((e) => e.eventId > lastEventId);
  }

  public import(event: ServerEvent): boolean {
    if (this.eventIds.has(event.eventId)) return false;
    this.events.push(event);
    this.eventIds.add(event.eventId);
    this.events.sort((a, b) => a.timestamp - b.timestamp || a.eventId - b.eventId);
    this.nextEventId = Math.max(this.nextEventId, event.eventId + 1);
    return true;
  }

  public importMany(events: ServerEvent[]): ServerEvent[] {
    const imported: ServerEvent[] = [];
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

  public subscribe(listener: (event: ServerEvent) => void): () => void {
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
