/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CommandMessage, EventMessage, type ClientCommand, type ServerEvent } from './schema.ts';

export interface WireInspectionMetrics {
  wireBytes: number;
  jsonBytes: number;
  savingsPercentage: number;
  hexPreview: string;
  fieldCount: number;
}

/**
 * Encodes a ClientCommand into Protobuf binary wire format
 */
export function encodeCommand(cmd: ClientCommand): Uint8Array {
  const errMsg = CommandMessage.verify(cmd);
  if (errMsg) throw new Error(`Protobuf Command verification failed: ${errMsg}`);
  const message = CommandMessage.create(cmd);
  return CommandMessage.encode(message).finish();
}

/**
 * Decodes Protobuf binary wire format into ClientCommand
 */
export function decodeCommand(buffer: Uint8Array): ClientCommand {
  const decoded = CommandMessage.decode(buffer);
  return CommandMessage.toObject(decoded, {
    defaults: true,
    longs: Number,
  }) as ClientCommand;
}

/**
 * Encodes a ServerEvent into Protobuf binary wire format
 */
export function encodeEvent(evt: ServerEvent): Uint8Array {
  const errMsg = EventMessage.verify(evt);
  if (errMsg) throw new Error(`Protobuf Event verification failed: ${errMsg}`);
  const message = EventMessage.create(evt);
  return EventMessage.encode(message).finish();
}

/**
 * Decodes Protobuf binary wire format into ServerEvent
 */
export function decodeEvent(buffer: Uint8Array): ServerEvent {
  const decoded = EventMessage.decode(buffer);
  return EventMessage.toObject(decoded, {
    defaults: true,
    longs: Number,
  }) as ServerEvent;
}

/**
 * Produces byte inspection metrics for the Live Timeline Inspector
 */
export function inspectWireMetrics(data: ClientCommand | ServerEvent, binaryBytes: Uint8Array): WireInspectionMetrics {
  const jsonStr = JSON.stringify(data);
  const jsonBytes = new TextEncoder().encode(jsonStr).length;
  const wireBytes = binaryBytes.length;
  const savings = Math.max(0, Math.round(((jsonBytes - wireBytes) / jsonBytes) * 100));

  let hex = '';
  for (let i = 0; i < Math.min(wireBytes, 16); i++) {
    hex += binaryBytes[i].toString(16).padStart(2, '0') + ' ';
  }
  if (wireBytes > 16) hex += '...';

  const fieldCount = Object.keys(data).filter((k) => (data as any)[k] !== undefined).length;

  return {
    wireBytes,
    jsonBytes,
    savingsPercentage: savings,
    hexPreview: hex.trim().toUpperCase(),
    fieldCount,
  };
}
