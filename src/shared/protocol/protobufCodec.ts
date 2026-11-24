/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { buildProtocol, type ClientCommand, type Protocol, type ServerEvent } from './schema.ts';

export interface WireInspectionMetrics {
  wireBytes: number;
  jsonBytes: number;
  savingsPercentage: number;
  hexPreview: string;
  fieldCount: number;
}

/** Binary encoders for one protocol (the core envelope plus a game's extension fields). */
export interface Codec {
  encodeCommand(cmd: ClientCommand): Uint8Array;
  decodeCommand(buffer: Uint8Array): ClientCommand;
  encodeEvent(evt: ServerEvent): Uint8Array;
  decodeEvent(buffer: Uint8Array): ServerEvent;
}

export function createCodec(protocol: Protocol = buildProtocol()): Codec {
  const { CommandMessage, EventMessage } = protocol;
  return {
    /** Encodes a ClientCommand into Protobuf binary wire format */
    encodeCommand(cmd) {
      const errMsg = CommandMessage.verify(cmd);
      if (errMsg) throw new Error(`Protobuf Command verification failed: ${errMsg}`);
      const message = CommandMessage.create(cmd);
      return CommandMessage.encode(message).finish();
    },
    /** Decodes Protobuf binary wire format into ClientCommand */
    decodeCommand(buffer) {
      const decoded = CommandMessage.decode(buffer);
      return CommandMessage.toObject(decoded, { defaults: true, longs: Number }) as ClientCommand;
    },
    /** Encodes a ServerEvent into Protobuf binary wire format */
    encodeEvent(evt) {
      const errMsg = EventMessage.verify(evt);
      if (errMsg) throw new Error(`Protobuf Event verification failed: ${errMsg}`);
      const message = EventMessage.create(evt);
      return EventMessage.encode(message).finish();
    },
    /** Decodes Protobuf binary wire format into ServerEvent */
    decodeEvent(buffer) {
      const decoded = EventMessage.decode(buffer);
      return EventMessage.toObject(decoded, { defaults: true, longs: Number }) as ServerEvent;
    },
  };
}

/** The core codec (no game fields). Games use `game.codec`, which includes their own fields. */
export const { encodeCommand, decodeCommand, encodeEvent, decodeEvent } = createCodec();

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
