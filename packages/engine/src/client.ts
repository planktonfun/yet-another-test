/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * micro-mmo-engine/client — the client side of the realm: prediction / reconciliation and the
 * network (PeerJS mesh + BroadcastChannel). Every player joins the game's realm automatically.
 */
export { PredictionEngine, type NetworkPacketRecord } from './client/netcode/predictionEngine.ts';
export {
  MultiTabNetwork,
  type ChannelHandler,
  type ChannelSender,
  type InternetStatus,
  type MultiTabMessage,
  type MultiTabPeer,
  type NetworkOptions,
} from './client/netcode/multiTabNetwork.ts';
