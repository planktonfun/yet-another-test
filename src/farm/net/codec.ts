/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Farm wire protocol: Protocol Buffers messages for farm commands and events,
 * encoded with protobufjs' low-level Writer/Reader. Unlike reflection-built
 * types this never generates code with `new Function`, so it also runs inside
 * sandboxed iframes with a strict content security policy (Astrocade).
 */

import protobuf from 'protobufjs';
import type { WireCodec } from '../../client/netcode/multiTabNetwork.ts';

export interface FarmCommand {
  type: string;
  entityId: number;
  seq?: number;
  x?: number;
  z?: number;
  dx?: number;
  dz?: number;
  item?: string;
  qty?: number;
  px?: number;
  pz?: number;
  face?: number;
  t?: number;
  key?: string;
  text?: string;
  value?: number;
}

export interface FarmEvent extends FarmCommand {
  /** 0 for transient events (movement paths, clock sync) that are never stored. */
  eventId: number;
  timestamp: number;
  seed?: number;
  sx?: number;
  sz?: number;
  dur?: number;
  data?: string;
}

type Kind = 'string' | 'uint32' | 'sint32' | 'float' | 'double';
type FieldSpec = readonly [number, string, Kind];

const WIRE_TYPE: Record<Kind, number> = { uint32: 0, sint32: 0, double: 1, string: 2, float: 5 };

const COMMAND_FIELDS: readonly FieldSpec[] = [
  [1, 'type', 'string'], [2, 'entityId', 'uint32'], [3, 'seq', 'uint32'], [4, 'x', 'sint32'], [5, 'z', 'sint32'],
  [6, 'dx', 'sint32'], [7, 'dz', 'sint32'], [8, 'item', 'string'], [9, 'qty', 'uint32'], [10, 'px', 'float'],
  [11, 'pz', 'float'], [12, 'face', 'float'], [13, 't', 'double'], [14, 'key', 'string'], [15, 'text', 'string'],
  [16, 'value', 'sint32'],
];

const EVENT_FIELDS: readonly FieldSpec[] = [
  [1, 'eventId', 'uint32'], [2, 'type', 'string'], [3, 'entityId', 'uint32'], [4, 'seq', 'uint32'],
  [5, 'timestamp', 'double'], [6, 'seed', 'uint32'], [7, 'x', 'sint32'], [8, 'z', 'sint32'], [9, 'dx', 'sint32'],
  [10, 'dz', 'sint32'], [11, 'item', 'string'], [12, 'qty', 'uint32'], [13, 'px', 'float'], [14, 'pz', 'float'],
  [15, 'face', 'float'], [16, 'key', 'string'], [17, 'text', 'string'], [18, 'value', 'sint32'], [19, 'sx', 'float'],
  [20, 'sz', 'float'], [21, 'dur', 'uint32'], [22, 'data', 'string'],
];

function encode(fields: readonly FieldSpec[], msg: Record<string, unknown>): Uint8Array {
  const w = protobuf.Writer.create();
  for (const [no, name, kind] of fields) {
    const v = msg[name];
    if (v === undefined || v === null || v === '' || v === 0) continue;
    w.uint32((no << 3) | WIRE_TYPE[kind]);
    switch (kind) {
      case 'string': w.string(String(v)); break;
      case 'uint32': w.uint32(Math.max(0, Math.floor(Number(v))) >>> 0); break;
      case 'sint32': w.sint32(Math.trunc(Number(v)) | 0); break;
      case 'float': w.float(Number(v)); break;
      case 'double': w.double(Number(v)); break;
    }
  }
  return w.finish();
}

function decode<T>(fields: readonly FieldSpec[], bytes: Uint8Array, base: Record<string, unknown>): T {
  const byNumber = new Map(fields.map((f) => [f[0], f]));
  const r = protobuf.Reader.create(bytes);
  const out: Record<string, unknown> = { ...base };
  while (r.pos < r.len) {
    const tag = r.uint32();
    const spec = byNumber.get(tag >>> 3);
    if (!spec || WIRE_TYPE[spec[2]] !== (tag & 7)) {
      r.skipType(tag & 7);
      continue;
    }
    switch (spec[2]) {
      case 'string': out[spec[1]] = r.string(); break;
      case 'uint32': out[spec[1]] = r.uint32(); break;
      case 'sint32': out[spec[1]] = r.sint32(); break;
      case 'float': out[spec[1]] = r.float(); break;
      case 'double': out[spec[1]] = r.double(); break;
    }
  }
  return out as T;
}

export function encodeFarmCommand(cmd: FarmCommand): Uint8Array {
  return encode(COMMAND_FIELDS, cmd as unknown as Record<string, unknown>);
}

export function decodeFarmCommand(bytes: Uint8Array): FarmCommand {
  return decode<FarmCommand>(COMMAND_FIELDS, bytes, { type: '', entityId: 0 });
}

export function encodeFarmEvent(evt: FarmEvent): Uint8Array {
  return encode(EVENT_FIELDS, evt as unknown as Record<string, unknown>);
}

export function decodeFarmEvent(bytes: Uint8Array): FarmEvent {
  return decode<FarmEvent>(EVENT_FIELDS, bytes, { type: '', entityId: 0, eventId: 0, timestamp: 0 });
}

export const farmCodec: WireCodec<FarmCommand, FarmEvent> = {
  encodeCommand: encodeFarmCommand,
  decodeCommand: decodeFarmCommand,
  encodeEvent: encodeFarmEvent,
  decodeEvent: decodeFarmEvent,
};

/** The command carried by a committed event (events are accepted commands plus seed and time). */
export function eventToCommand(evt: FarmEvent): FarmCommand {
  const { type, entityId, seq, x, z, dx, dz, item, qty, px, pz, face, key, text, value } = evt;
  return { type, entityId, seq, x, z, dx, dz, item, qty, px, pz, face, t: evt.timestamp, key, text, value };
}
