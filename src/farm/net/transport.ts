/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The farm's transport: the template's MultiTabNetwork (PeerJS WebRTC mesh plus
 * BroadcastChannel between local tabs) in its own channel namespace, carrying the
 * farm's protobuf commands and events.
 */

import { MultiTabNetwork, type MultiTabNetworkOptions } from '../../client/netcode/multiTabNetwork.ts';
import { farmCodec, type FarmCommand, type FarmEvent } from './codec.ts';

export function createFarmNet(options: MultiTabNetworkOptions<FarmCommand, FarmEvent>) {
  return new MultiTabNetwork<FarmCommand, FarmEvent>({
    ...options,
    channelPrefix: 'sunpatch',
    codec: farmCodec,
    classType: 'artisan',
  });
}
