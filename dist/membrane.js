export function canSeatObserve(seat, membrane) {
    return !membrane.denySeats?.includes(seat.id)
        && (membrane.allowSeats === undefined || membrane.allowSeats.includes(seat.id))
        && (membrane.requireCapabilities ?? []).every(cap => seat.capabilities.includes(cap));
}
export function projectPayload(payload, viewerSeat, projector) {
    return projector ? projector(payload, viewerSeat) : payload;
}
export function canSeatObserveChannel(seat, channel) {
    // All four archetypes require membership. Removing the last member closes the room.
    if (!["public", "private", "backstage", "ruling"].includes(channel.archetype))
        return false;
    return canSeatObserve(seat, {
        allowSeats: channel.members,
        requireCapabilities: channel.capabilitiesRequired,
    });
}
export function canSeatObserveMessage(seat, message) {
    return seat.id === message.fromSeatId || canSeatObserve(seat, { allowSeats: message.toSeatIds });
}
//# sourceMappingURL=membrane.js.map