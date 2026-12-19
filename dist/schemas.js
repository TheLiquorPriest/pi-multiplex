import { arr, bool, int, lit, map, nul, num, obj, oneOf, opt, recursive, str, union, } from "@earendil-works/pi-schema";
const text = str({ minLength: 1, pattern: "^[^\\u0000]+$" });
const names = arr(text, { uniqueItems: true });
const natural = int({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const positive = int({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const timestamp = num({ minimum: 0 });
const now = opt(timestamp);
export const JsonValueSchema = recursive("MuxJson", self => union([nul(), bool(), num(), str(), arr(self), map(self)]));
const metadata = opt(map(JsonValueSchema));
export const MuxSeatKindSchema = oneOf(["pi_agent", "human", "external"]);
export const MuxChannelArchetypeSchema = oneOf(["public", "private", "backstage", "ruling"]);
export const MuxDeliveryModeSchema = oneOf(["wake", "steer", "passive", "staged"]);
export const MuxDispositionSchema = oneOf(["live", "rehearsal", "promoted", "discarded"]);
export const MuxMembraneSpecSchema = obj({
    allowSeats: opt(names), denySeats: opt(names), requireCapabilities: opt(names),
    archetype: opt(MuxChannelArchetypeSchema),
});
export const SeatFaultRecordSchema = obj({
    seatId: text,
    code: oneOf(["auth_expired", "quota_exceeded", "process_exited", "transport_lost", "cancelled", "execution_error"]),
    message: str(), retryable: bool(), at: timestamp,
});
const status = oneOf(["idle", "running", "parked", "faulted"]);
const seat = {
    id: text, name: text, kind: MuxSeatKindSchema, conversationId: opt(positive),
    toolAllowlist: opt(map(oneOf(["on", "off", "deferred"]))), lastFault: opt(SeatFaultRecordSchema),
};
export const MuxSeatRecordSchema = obj({ ...seat, capabilities: names, status });
export const MuxBarrierModeSchema = union([
    obj({ kind: lit("any") }), obj({ kind: lit("all") }), obj({ kind: lit("quorum"), count: positive }),
]);
const ancestry = arr(obj({ sessionId: text, maxSeq: natural }));
export const MuxLineageDocSchema = obj({
    sessionId: text, parentSessionId: opt(text), forkSeq: opt(natural), ancestry,
    disposition: MuxDispositionSchema, label: opt(str()), baseCheckpointSessionId: opt(text), createdAt: timestamp,
});
export const MuxSeatsDocSchema = obj({ seats: map(MuxSeatRecordSchema), waitSeq: natural });
const channel = { id: text, archetype: MuxChannelArchetypeSchema, members: names, metadata };
export const MuxChannelDocSchema = obj({
    ...channel, capabilitiesRequired: names, headMsgSeq: natural, createdAt: timestamp,
});
const message = {
    channelId: text, fromSeatId: text, toSeatIds: opt(names), delivery: MuxDeliveryModeSchema,
    stage: opt(text), payload: JsonValueSchema, tags: opt(arr(str())),
};
export const MuxMessageDocSchema = obj({ ...message, seq: positive, createdAt: timestamp });
export const MuxCursorDocSchema = obj({
    seatId: text, channelId: text, lastReadSeq: natural, updatedAt: timestamp,
});
export const MuxStageDocSchema = obj({
    stage: text, seatId: text, pendingMessageKeys: arr(text), updatedAt: timestamp,
});
const artifact = {
    id: text, kind: text, revision: positive, locked: bool(), lockedBy: opt(text), signOffs: names,
    releasedThroughPart: opt(text), partOrder: names, membrane: MuxMembraneSpecSchema, updatedAt: timestamp,
};
export const MuxArtifactDocSchema = obj(artifact);
export const MuxArtifactPartDocSchema = obj({
    artifactId: text, partId: text, revision: positive, content: str(), metadata, authorSeatId: text, updatedAt: timestamp,
});
const barrier = {
    waitingSeatId: text, targetSeatIds: names, mode: MuxBarrierModeSchema, satisfiedBy: names,
    faults: map(SeatFaultRecordSchema), status: oneOf(["waiting", "satisfied", "faulted", "timed_out", "cancelled"]),
    deadlineAt: opt(timestamp), channelId: opt(text), createdAt: opt(timestamp),
};
export const MuxBarrierDocSchema = obj({ ...barrier, id: text, signalKey: text, taskId: opt(positive) });
export const SeatTurnSignalPayloadSchema = obj({ seatId: text, value: JsonValueSchema });
export const SeatFaultSignalPayloadSchema = SeatFaultRecordSchema;
export const MuxWaitWakePayloadSchema = obj({
    barrierId: text, channelId: text, satisfiedBy: names, seq: positive,
});
// Schemas describe the transportable options. Host functions and Chord contexts stay out of JSON.
const init = { sessionId: text, disposition: opt(MuxDispositionSchema), label: opt(str()), now };
export const InitSessionLineageOptionsSchema = obj(init);
export const ForkSessionLineageOptionsSchema = obj({
    ...init, parentSessionId: text, forkSeq: natural, parentAncestry: ancestry,
});
export const CompactLineageOptionsSchema = obj({ force: opt(bool()), baseCheckpointSessionId: opt(text) });
export const PromoteArtifactsOptionsSchema = obj({
    fromSessionId: text, toSessionId: text, artifactIds: names, now,
});
export const RegisterSeatInputSchema = obj({ ...seat, capabilities: opt(names), status: opt(status) });
export const ParkSeatTurnOptionsSchema = obj({
    targetSeatId: text, kind: oneOf(["question", "approval", "turn_input"]), prompt: JsonValueSchema, metadata, now,
});
export const CreateChannelOptionsSchema = obj({ ...channel, capabilitiesRequired: opt(names), now });
export const PostChannelMessageOptionsSchema = obj({ ...message, now });
export const DrainStageOptionsSchema = obj({ stage: text, seatIds: opt(names), now });
export const WaitForMessagesOptionsSchema = obj({
    seatId: text, channelId: text, fromSeats: opt(names), mode: MuxBarrierModeSchema,
    taskId: opt(positive), timeoutMs: opt(natural), now,
});
export const MapParallelOptionsSchema = obj({ maxConcurrency: positive });
const change = { artifactId: text, expectedRevision: opt(natural), now };
const part = { ...change, partId: text, content: str(), metadata };
export const MuxArtifactActionSchema = union([
    obj({ ...change, action: lit("create"), kind: text, membrane: opt(MuxMembraneSpecSchema) }),
    obj({ ...part, action: lit("upsertPart"), authorSeatId: text, afterPartId: opt(text), expectedPartRevision: opt(natural) }),
    obj({ ...part, action: lit("editPart"), authorSeatId: opt(text), expectedPartRevision: positive }),
    obj({ ...change, action: lit("releaseThrough"), partId: text }),
    obj({ ...change, action: lit("signOff"), seatId: text }),
    obj({ ...change, action: lit("lock"), seatId: text }),
    obj({ ...change, action: lit("amend"), reason: text, expectedRevision: positive, seatId: opt(text) }),
]);
export const MuxArtifactViewSchema = obj({ ...artifact, parts: arr(MuxArtifactPartDocSchema) });
export const ReadMultiplexViewOptionsSchema = obj({
    sessionId: text, viewerSeatId: text, channelId: opt(text), beforeSeq: opt(positive), limit: opt(natural),
});
export const ReadMultiplexViewResultSchema = obj({
    seats: arr(MuxSeatRecordSchema), visibleChannels: arr(MuxChannelDocSchema), messages: arr(MuxMessageDocSchema),
    artifacts: arr(MuxArtifactViewSchema), activeBarriers: arr(obj(barrier)), coordinationSummary: arr(str()),
});
//# sourceMappingURL=schemas.js.map