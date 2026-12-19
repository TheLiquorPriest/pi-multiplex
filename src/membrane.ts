import type { MuxSeatRecord, MuxMembraneSpec, MuxChannelDoc, MuxMessageDoc, MuxProjector } from "./schemas.ts";

export function canSeatObserve(seat: MuxSeatRecord, membrane: MuxMembraneSpec): boolean {
  return !membrane.denySeats?.includes(seat.id)
    && (membrane.allowSeats === undefined || membrane.allowSeats.includes(seat.id))
    && (membrane.requireCapabilities ?? []).every(cap => seat.capabilities.includes(cap));
}

export function projectPayload<T>(payload: T, viewerSeat: MuxSeatRecord, projector?: MuxProjector<T>): T | null {
  return projector ? projector(payload, viewerSeat) : payload;
}

export function canSeatObserveChannel(seat: MuxSeatRecord, channel: MuxChannelDoc): boolean {
  // All four archetypes require membership. Removing the last member closes the room.
  if (!["public", "private", "backstage", "ruling"].includes(channel.archetype)) return false;
  return canSeatObserve(seat, {
    allowSeats: channel.members,
    requireCapabilities: channel.capabilitiesRequired,
  });
}

export function canSeatObserveMessage(seat: MuxSeatRecord, message: MuxMessageDoc): boolean {
  return seat.id === message.fromSeatId || canSeatObserve(seat, { allowSeats: message.toSeatIds });
}
