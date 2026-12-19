import { RESERVED_SEGMENTS } from "@earendil-works/chord/delta";
import { MuxChannelDocFamily as Channels, MuxSeatsDocToken as Seats, SeatTurnSignal } from "./docs.js";
import { catalog, get, inherited, put, saveCatalog, validate } from "./persistence.js";
import { CreateChannelOptionsSchema, ParkSeatTurnOptionsSchema, RegisterSeatInputSchema, } from "./schemas.js";
export async function roster(tx) {
    return get(tx, Seats, "roster", await inherited(tx, Seats, "roster") ?? { seats: {}, waitSeq: 0 });
}
export function seatOf(roster, id) {
    if (!Object.hasOwn(roster.seats, id))
        throw new Error(`Unknown seat ${id}`);
    return roster.seats[id];
}
function verifyStatus(id, status, fault) {
    if ((fault && fault.seatId !== id) || (status === "faulted" && !fault))
        throw new Error("Seat fault mismatch");
}
export async function registerSeat(tx, input) {
    const record = validate(RegisterSeatInputSchema, input);
    const { id, capabilities = [], status = "idle" } = record;
    if (id.includes(":") || RESERVED_SEGMENTS.has(id))
        throw new Error("Invalid seat ID");
    verifyStatus(id, status, record.lastFault);
    await catalog(tx);
    const doc = await roster(tx);
    if (Object.hasOwn(doc.seats, id))
        throw new Error(`Duplicate seat ${id}`);
    doc.seats[id] = { ...record, capabilities, status };
    return (await put(tx, Seats, "roster", doc)).seats[id];
}
export async function updateSeatStatus(tx, seatId, status, lastFault) {
    await catalog(tx);
    const doc = await roster(tx);
    const seat = seatOf(doc, seatId);
    verifyStatus(seatId, status, lastFault);
    seat.status = status;
    if (lastFault)
        seat.lastFault = lastFault;
    else
        delete seat.lastFault;
    return (await put(tx, Seats, "roster", doc)).seats[seatId];
}
export async function parkSeatTurn(tx, input) {
    const checkpoint = validate(ParkSeatTurnOptionsSchema, { ...input, now: input.now ?? Date.now() });
    await catalog(tx);
    const doc = await roster(tx);
    const seat = seatOf(doc, input.targetSeatId);
    if (seat.status === "faulted")
        throw new Error("Cannot park a faulted seat");
    seat.status = "parked";
    const key = `seat:${seat.id}:turn:${++doc.waitSeq}`;
    await put(tx, Seats, "roster", doc);
    return { kind: "sleep", signals: [SeatTurnSignal.key(key)], checkpoint };
}
export async function createChannel(tx, input) {
    const { now = Date.now(), capabilitiesRequired = [], ...channel } = validate(CreateChannelOptionsSchema, input);
    const index = await catalog(tx);
    if (index.channels.includes(channel.id) || await inherited(tx, Channels, channel.id)) {
        throw new Error(`Duplicate channel ${channel.id}`);
    }
    const doc = await roster(tx);
    for (const id of channel.members)
        seatOf(doc, id);
    index.channels.push(channel.id);
    await saveCatalog(tx, index);
    return put(tx, Channels, channel.id, { ...channel, capabilitiesRequired, createdAt: now, headMsgSeq: 0 });
}
export async function channelOf(tx, id) {
    return get(tx, Channels, id, await inherited(tx, Channels, id));
}
export async function addChannelMember(tx, channelId, seatId) {
    await catalog(tx);
    seatOf(await roster(tx), seatId);
    const channel = await channelOf(tx, channelId);
    if (!channel.members.includes(seatId))
        channel.members.push(seatId);
    return put(tx, Channels, channelId, channel);
}
export async function removeChannelMember(tx, channelId, seatId) {
    await catalog(tx);
    const channel = await channelOf(tx, channelId);
    channel.members = channel.members.filter(id => id !== seatId);
    return put(tx, Channels, channelId, channel);
}
//# sourceMappingURL=seats.js.map