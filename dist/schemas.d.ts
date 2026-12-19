import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { InputSubmissionDraft, Session, Storage, TaskId, ToolPark, Tx } from "@earendil-works/pi-durable";
import { type Static } from "@earendil-works/pi-schema";
export type { JsonValue };
export declare const JsonValueSchema: import("@earendil-works/pi-schema").Schema<JsonValue>;
export declare const MuxSeatKindSchema: import("@earendil-works/pi-schema").Schema<"external" | "human" | "pi_agent">;
export declare const MuxChannelArchetypeSchema: import("@earendil-works/pi-schema").Schema<"backstage" | "private" | "public" | "ruling">;
export declare const MuxDeliveryModeSchema: import("@earendil-works/pi-schema").Schema<"passive" | "staged" | "steer" | "wake">;
export declare const MuxDispositionSchema: import("@earendil-works/pi-schema").Schema<"discarded" | "live" | "promoted" | "rehearsal">;
export type MuxSeatKind = Static<typeof MuxSeatKindSchema>;
export type MuxChannelArchetype = Static<typeof MuxChannelArchetypeSchema>;
export type MuxDeliveryMode = Static<typeof MuxDeliveryModeSchema>;
export type MuxDisposition = Static<typeof MuxDispositionSchema>;
export declare const MuxMembraneSpecSchema: import("@earendil-works/pi-schema").Schema<{
    allowSeats?: string[] | undefined;
    denySeats?: string[] | undefined;
    requireCapabilities?: string[] | undefined;
    archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
}>;
type ReadonlyFields<T> = {
    readonly [K in keyof T]: NonNullable<T[K]> extends string[] ? readonly string[] : Readonly<T[K]>;
};
export type MuxMembraneSpec = ReadonlyFields<Static<typeof MuxMembraneSpecSchema>>;
export declare const SeatFaultRecordSchema: import("@earendil-works/pi-schema").Schema<{
    seatId: string;
    code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
    message: string;
    retryable: boolean;
    at: number;
}>;
export type SeatFaultRecord = Readonly<Static<typeof SeatFaultRecordSchema>>;
export declare const MuxSeatRecordSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    name: string;
    kind: "external" | "human" | "pi_agent";
    conversationId?: number | undefined;
    toolAllowlist?: Record<string, "deferred" | "off" | "on"> | undefined;
    lastFault?: {
        seatId: string;
        code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
        message: string;
        retryable: boolean;
        at: number;
    } | undefined;
    capabilities: string[];
    status: "faulted" | "idle" | "parked" | "running";
}>;
export type MuxSeatRecord = ReadonlyFields<Static<typeof MuxSeatRecordSchema>>;
export declare const MuxBarrierModeSchema: import("@earendil-works/pi-schema").Schema<{
    kind: "any";
} | {
    kind: "all";
} | {
    kind: "quorum";
    count: number;
}>;
export type MuxBarrierMode = Readonly<Static<typeof MuxBarrierModeSchema>>;
export declare const MuxLineageDocSchema: import("@earendil-works/pi-schema").Schema<{
    sessionId: string;
    parentSessionId?: string | undefined;
    forkSeq?: number | undefined;
    ancestry: {
        sessionId: string;
        maxSeq: number;
    }[];
    disposition: "discarded" | "live" | "promoted" | "rehearsal";
    label?: string | undefined;
    baseCheckpointSessionId?: string | undefined;
    createdAt: number;
}>;
export declare const MuxSeatsDocSchema: import("@earendil-works/pi-schema").Schema<{
    seats: Record<string, {
        id: string;
        name: string;
        kind: "external" | "human" | "pi_agent";
        conversationId?: number | undefined;
        toolAllowlist?: Record<string, "deferred" | "off" | "on"> | undefined;
        lastFault?: {
            seatId: string;
            code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
            message: string;
            retryable: boolean;
            at: number;
        } | undefined;
        capabilities: string[];
        status: "faulted" | "idle" | "parked" | "running";
    }>;
    waitSeq: number;
}>;
export declare const MuxChannelDocSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
export declare const MuxMessageDocSchema: import("@earendil-works/pi-schema").Schema<{
    channelId: string;
    fromSeatId: string;
    toSeatIds?: string[] | undefined;
    delivery: "passive" | "staged" | "steer" | "wake";
    stage?: string | undefined;
    payload: string | number | boolean | JsonValue[] | {
        [key: string]: JsonValue;
    } | null;
    tags?: string[] | undefined;
    seq: number;
    createdAt: number;
}>;
export declare const MuxCursorDocSchema: import("@earendil-works/pi-schema").Schema<{
    seatId: string;
    channelId: string;
    lastReadSeq: number;
    updatedAt: number;
}>;
export declare const MuxStageDocSchema: import("@earendil-works/pi-schema").Schema<{
    stage: string;
    seatId: string;
    pendingMessageKeys: string[];
    updatedAt: number;
}>;
export declare const MuxArtifactDocSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    kind: string;
    revision: number;
    locked: boolean;
    lockedBy?: string | undefined;
    signOffs: string[];
    releasedThroughPart?: string | undefined;
    partOrder: string[];
    membrane: {
        allowSeats?: string[] | undefined;
        denySeats?: string[] | undefined;
        requireCapabilities?: string[] | undefined;
        archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
    };
    updatedAt: number;
}>;
export declare const MuxArtifactPartDocSchema: import("@earendil-works/pi-schema").Schema<{
    artifactId: string;
    partId: string;
    revision: number;
    content: string;
    metadata?: Record<string, JsonValue> | undefined;
    authorSeatId: string;
    updatedAt: number;
}>;
export declare const MuxBarrierDocSchema: import("@earendil-works/pi-schema").Schema<{
    waitingSeatId: string;
    targetSeatIds: string[];
    mode: {
        kind: "any";
    } | {
        kind: "all";
    } | {
        kind: "quorum";
        count: number;
    };
    satisfiedBy: string[];
    faults: Record<string, {
        seatId: string;
        code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
        message: string;
        retryable: boolean;
        at: number;
    }>;
    status: "cancelled" | "faulted" | "satisfied" | "timed_out" | "waiting";
    deadlineAt?: number | undefined;
    channelId?: string | undefined;
    createdAt?: number | undefined;
    id: string;
    signalKey: string;
    taskId?: number | undefined;
}>;
export type MuxLineageDoc = Static<typeof MuxLineageDocSchema>;
export type MuxSeatsDoc = Static<typeof MuxSeatsDocSchema>;
export type MuxChannelDoc = Static<typeof MuxChannelDocSchema>;
export type MuxMessageDoc = Static<typeof MuxMessageDocSchema>;
export type MuxCursorDoc = Static<typeof MuxCursorDocSchema>;
export type MuxStageDoc = Static<typeof MuxStageDocSchema>;
export type MuxArtifactDoc = Static<typeof MuxArtifactDocSchema>;
export type MuxArtifactPartDoc = Static<typeof MuxArtifactPartDocSchema>;
export type MuxBarrierDoc = Static<typeof MuxBarrierDocSchema>;
export declare const SeatTurnSignalPayloadSchema: import("@earendil-works/pi-schema").Schema<{
    seatId: string;
    value: string | number | boolean | JsonValue[] | {
        [key: string]: JsonValue;
    } | null;
}>;
export declare const SeatFaultSignalPayloadSchema: import("@earendil-works/pi-schema").Schema<{
    seatId: string;
    code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
    message: string;
    retryable: boolean;
    at: number;
}>;
export declare const MuxWaitWakePayloadSchema: import("@earendil-works/pi-schema").Schema<{
    barrierId: string;
    channelId: string;
    satisfiedBy: string[];
    seq: number;
}>;
export type SeatTurnSignalPayload = Static<typeof SeatTurnSignalPayloadSchema>;
export type SeatFaultSignalPayload = Static<typeof SeatFaultSignalPayloadSchema>;
export type MuxWaitWakePayload = Static<typeof MuxWaitWakePayloadSchema>;
export declare const InitSessionLineageOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    sessionId: string;
    disposition?: "discarded" | "live" | "promoted" | "rehearsal" | undefined;
    label?: string | undefined;
    now?: number | undefined;
}>;
export declare const ForkSessionLineageOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    sessionId: string;
    disposition?: "discarded" | "live" | "promoted" | "rehearsal" | undefined;
    label?: string | undefined;
    now?: number | undefined;
    parentSessionId: string;
    forkSeq: number;
    parentAncestry: {
        sessionId: string;
        maxSeq: number;
    }[];
}>;
export declare const CompactLineageOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    force?: boolean | undefined;
    baseCheckpointSessionId?: string | undefined;
}>;
export declare const PromoteArtifactsOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    fromSessionId: string;
    toSessionId: string;
    artifactIds: string[];
    now?: number | undefined;
}>;
export type InitSessionLineageOptions = Static<typeof InitSessionLineageOptionsSchema>;
export type ForkSessionLineageOptions = Static<typeof ForkSessionLineageOptionsSchema>;
export type CompactLineageOptions = Static<typeof CompactLineageOptionsSchema> & {
    /** Supply the owning Session when the branch has a live writer. */
    session?: Session;
    /** Allocate and register a fresh checkpoint store with the resolver. */
    createStorage?: (sessionId: string) => Storage | Promise<Storage>;
};
export type PromoteArtifactsOptions = Static<typeof PromoteArtifactsOptionsSchema> & {
    transform?: MuxArtifactTransform;
    ctx?: Context;
};
export type MuxArtifactTransform = (artifact: MuxArtifactView) => MuxArtifactView;
export declare const RegisterSeatInputSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    name: string;
    kind: "external" | "human" | "pi_agent";
    conversationId?: number | undefined;
    toolAllowlist?: Record<string, "deferred" | "off" | "on"> | undefined;
    lastFault?: {
        seatId: string;
        code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
        message: string;
        retryable: boolean;
        at: number;
    } | undefined;
    capabilities?: string[] | undefined;
    status?: "faulted" | "idle" | "parked" | "running" | undefined;
}>;
export declare const ParkSeatTurnOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    targetSeatId: string;
    kind: "approval" | "question" | "turn_input";
    prompt: string | number | boolean | JsonValue[] | {
        [key: string]: JsonValue;
    } | null;
    metadata?: Record<string, JsonValue> | undefined;
    now?: number | undefined;
}>;
export declare const CreateChannelOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, JsonValue> | undefined;
    capabilitiesRequired?: string[] | undefined;
    now?: number | undefined;
}>;
export declare const PostChannelMessageOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    channelId: string;
    fromSeatId: string;
    toSeatIds?: string[] | undefined;
    delivery: "passive" | "staged" | "steer" | "wake";
    stage?: string | undefined;
    payload: string | number | boolean | JsonValue[] | {
        [key: string]: JsonValue;
    } | null;
    tags?: string[] | undefined;
    now?: number | undefined;
}>;
export declare const DrainStageOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    stage: string;
    seatIds?: string[] | undefined;
    now?: number | undefined;
}>;
export declare const WaitForMessagesOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    seatId: string;
    channelId: string;
    fromSeats?: string[] | undefined;
    mode: {
        kind: "any";
    } | {
        kind: "all";
    } | {
        kind: "quorum";
        count: number;
    };
    taskId?: number | undefined;
    timeoutMs?: number | undefined;
    now?: number | undefined;
}>;
export declare const MapParallelOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    maxConcurrency: number;
}>;
export type RegisterSeatInput = ReadonlyFields<Static<typeof RegisterSeatInputSchema>>;
export type ParkSeatTurnOptions = Static<typeof ParkSeatTurnOptionsSchema>;
export type SeatTurnPark = Extract<ToolPark<ParkSeatTurnOptions>, {
    kind: "sleep";
}> & {
    signals: [{
        signal: string;
        key: string;
    }];
    checkpoint: ParkSeatTurnOptions;
};
export type CreateChannelOptions = Static<typeof CreateChannelOptionsSchema>;
export type PostChannelMessageOptions = Static<typeof PostChannelMessageOptionsSchema> & {
    wakeConversation?: (seat: MuxSeatRecord, message: MuxMessageDoc, tx: Tx, input: InputSubmissionDraft) => unknown;
    deliverSignal?: (seat: MuxSeatRecord, park: SeatTurnPark, tx: Tx) => unknown;
};
export type PostChannelMessageResult = {
    message: MuxMessageDoc;
    turns: SeatTurnPark[];
    admissions: {
        seatId: string;
        input: InputSubmissionDraft;
    }[];
};
export type DrainStageOptions = Static<typeof DrainStageOptionsSchema> & {
    ctx?: Context;
};
export type WaitForMessagesOptions = Omit<Static<typeof WaitForMessagesOptionsSchema>, "taskId"> & {
    taskId?: TaskId;
};
export type MapParallelOptions = Static<typeof MapParallelOptionsSchema> & {
    signal?: AbortSignal;
};
export type WaitForMessagesResult = {
    status: "ready";
    messages: MuxMessageDoc[];
} | {
    status: "faulted";
    faults: Record<string, SeatFaultRecord>;
} | {
    status: "parked";
    barrier: MuxBarrierDoc;
    park: Extract<ToolPark, {
        kind: "sleep";
    }>;
};
export declare const MuxArtifactActionSchema: import("@earendil-works/pi-schema").Schema<{
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    action: "create";
    kind: string;
    membrane?: {
        allowSeats?: string[] | undefined;
        denySeats?: string[] | undefined;
        requireCapabilities?: string[] | undefined;
        archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
    } | undefined;
} | {
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    partId: string;
    content: string;
    metadata?: Record<string, JsonValue> | undefined;
    action: "upsertPart";
    authorSeatId: string;
    afterPartId?: string | undefined;
    expectedPartRevision?: number | undefined;
} | {
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    partId: string;
    content: string;
    metadata?: Record<string, JsonValue> | undefined;
    action: "editPart";
    authorSeatId?: string | undefined;
    expectedPartRevision: number;
} | {
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    action: "releaseThrough";
    partId: string;
} | {
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    action: "signOff";
    seatId: string;
} | {
    artifactId: string;
    expectedRevision?: number | undefined;
    now?: number | undefined;
    action: "lock";
    seatId: string;
} | {
    artifactId: string;
    now?: number | undefined;
    action: "amend";
    reason: string;
    expectedRevision: number;
    seatId?: string | undefined;
}>;
export type MuxArtifactAction = Static<typeof MuxArtifactActionSchema>;
export type MuxArtifactResult = {
    ok: true;
    artifact: MuxArtifactDoc;
    part?: MuxArtifactPartDoc;
} | {
    ok: false;
    error: "conflict_revision";
    currentRevision: number;
} | {
    ok: false;
    error: "not_found" | "locked" | "not_locked" | "non_monotonic_release" | "invalid_order";
};
export type MuxProjector<T> = (payload: T, viewerSeat: MuxSeatRecord) => T | null;
export declare const MuxArtifactViewSchema: import("@earendil-works/pi-schema").Schema<{
    id: string;
    kind: string;
    revision: number;
    locked: boolean;
    lockedBy?: string | undefined;
    signOffs: string[];
    releasedThroughPart?: string | undefined;
    partOrder: string[];
    membrane: {
        allowSeats?: string[] | undefined;
        denySeats?: string[] | undefined;
        requireCapabilities?: string[] | undefined;
        archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
    };
    updatedAt: number;
    parts: {
        artifactId: string;
        partId: string;
        revision: number;
        content: string;
        metadata?: Record<string, JsonValue> | undefined;
        authorSeatId: string;
        updatedAt: number;
    }[];
}>;
export type MuxArtifactView = Static<typeof MuxArtifactViewSchema>;
export declare const ReadMultiplexViewOptionsSchema: import("@earendil-works/pi-schema").Schema<{
    sessionId: string;
    viewerSeatId: string;
    channelId?: string | undefined;
    beforeSeq?: number | undefined;
    limit?: number | undefined;
}>;
export type ReadMultiplexViewOptions = Static<typeof ReadMultiplexViewOptionsSchema> & {
    projector?: MuxProjector<MuxMessageDoc | MuxArtifactView>;
    ctx?: Context;
};
export declare const ReadMultiplexViewResultSchema: import("@earendil-works/pi-schema").Schema<{
    seats: {
        id: string;
        name: string;
        kind: "external" | "human" | "pi_agent";
        conversationId?: number | undefined;
        toolAllowlist?: Record<string, "deferred" | "off" | "on"> | undefined;
        lastFault?: {
            seatId: string;
            code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
            message: string;
            retryable: boolean;
            at: number;
        } | undefined;
        capabilities: string[];
        status: "faulted" | "idle" | "parked" | "running";
    }[];
    visibleChannels: {
        id: string;
        archetype: "backstage" | "private" | "public" | "ruling";
        members: string[];
        metadata?: Record<string, JsonValue> | undefined;
        capabilitiesRequired: string[];
        headMsgSeq: number;
        createdAt: number;
    }[];
    messages: {
        channelId: string;
        fromSeatId: string;
        toSeatIds?: string[] | undefined;
        delivery: "passive" | "staged" | "steer" | "wake";
        stage?: string | undefined;
        payload: string | number | boolean | JsonValue[] | {
            [key: string]: JsonValue;
        } | null;
        tags?: string[] | undefined;
        seq: number;
        createdAt: number;
    }[];
    artifacts: {
        id: string;
        kind: string;
        revision: number;
        locked: boolean;
        lockedBy?: string | undefined;
        signOffs: string[];
        releasedThroughPart?: string | undefined;
        partOrder: string[];
        membrane: {
            allowSeats?: string[] | undefined;
            denySeats?: string[] | undefined;
            requireCapabilities?: string[] | undefined;
            archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
        };
        updatedAt: number;
        parts: {
            artifactId: string;
            partId: string;
            revision: number;
            content: string;
            metadata?: Record<string, JsonValue> | undefined;
            authorSeatId: string;
            updatedAt: number;
        }[];
    }[];
    activeBarriers: {
        waitingSeatId: string;
        targetSeatIds: string[];
        mode: {
            kind: "any";
        } | {
            kind: "all";
        } | {
            kind: "quorum";
            count: number;
        };
        satisfiedBy: string[];
        faults: Record<string, {
            seatId: string;
            code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
            message: string;
            retryable: boolean;
            at: number;
        }>;
        status: "cancelled" | "faulted" | "satisfied" | "timed_out" | "waiting";
        deadlineAt?: number | undefined;
        channelId?: string | undefined;
        createdAt?: number | undefined;
    }[];
    coordinationSummary: string[];
}>;
export type ReadMultiplexViewResult = Static<typeof ReadMultiplexViewResultSchema>;
//# sourceMappingURL=schemas.d.ts.map