import { type JsonObject, type SessionDocFamilyToken } from "@earendil-works/pi-durable";
import { type Schema } from "@earendil-works/pi-schema";
export type MuxFamily<T extends JsonObject> = SessionDocFamilyToken<T, T | null> & {
    parse(value: unknown): T;
};
export declare function muxFamily<T extends JsonObject>(kind: string, schema: Schema<T>): MuxFamily<T>;
export declare const MuxLineageDocToken: MuxFamily<{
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
export declare const MuxSeatsDocToken: MuxFamily<{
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
export declare const MuxChannelDocFamily: MuxFamily<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
export declare const MuxMessageDocFamily: MuxFamily<{
    channelId: string;
    fromSeatId: string;
    toSeatIds?: string[] | undefined;
    delivery: "passive" | "staged" | "steer" | "wake";
    stage?: string | undefined;
    payload: string | number | boolean | import("@earendil-works/chord/json").JsonValue[] | {
        [key: string]: import("@earendil-works/chord/json").JsonValue;
    } | null;
    tags?: string[] | undefined;
    seq: number;
    createdAt: number;
}>;
export declare const MuxCursorDocFamily: MuxFamily<{
    seatId: string;
    channelId: string;
    lastReadSeq: number;
    updatedAt: number;
}>;
export declare const MuxStageDocFamily: MuxFamily<{
    stage: string;
    seatId: string;
    pendingMessageKeys: string[];
    updatedAt: number;
}>;
export declare const MuxArtifactDocFamily: MuxFamily<{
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
export declare const MuxArtifactPartDocFamily: MuxFamily<{
    artifactId: string;
    partId: string;
    revision: number;
    content: string;
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    authorSeatId: string;
    updatedAt: number;
}>;
export declare const MuxBarrierDocFamily: MuxFamily<{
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
export declare const SeatTurnSignal: import("@earendil-works/pi-durable").SignalToken<{
    seatId: string;
    value: string | number | boolean | import("@earendil-works/chord/json").JsonValue[] | {
        [key: string]: import("@earendil-works/chord/json").JsonValue;
    } | null;
}>;
export declare const SeatFaultSignal: import("@earendil-works/pi-durable").SignalToken<{
    seatId: string;
    code: "auth_expired" | "cancelled" | "execution_error" | "process_exited" | "quota_exceeded" | "transport_lost";
    message: string;
    retryable: boolean;
    at: number;
}>;
export declare const MuxWaitSignal: import("@earendil-works/pi-durable").SignalToken<{
    barrierId: string;
    channelId: string;
    satisfiedBy: string[];
    seq: number;
}>;
//# sourceMappingURL=docs.d.ts.map