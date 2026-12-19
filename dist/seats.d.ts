import type { Tx } from "@earendil-works/pi-durable";
import { type CreateChannelOptions, type MuxSeatRecord, type MuxSeatsDoc, type ParkSeatTurnOptions, type RegisterSeatInput, type SeatFaultRecord, type SeatTurnPark } from "./schemas.ts";
export declare function roster(tx: Tx): Promise<{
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
export declare function seatOf(roster: MuxSeatsDoc, id: string): {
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
};
export declare function registerSeat(tx: Tx, input: RegisterSeatInput): Promise<MuxSeatRecord>;
export declare function updateSeatStatus(tx: Tx, seatId: string, status: MuxSeatRecord["status"], lastFault?: SeatFaultRecord): Promise<{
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
export declare function parkSeatTurn(tx: Tx, input: ParkSeatTurnOptions): Promise<SeatTurnPark>;
export declare function createChannel(tx: Tx, input: CreateChannelOptions): Promise<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
export declare function channelOf(tx: Tx, id: string): Promise<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
export declare function addChannelMember(tx: Tx, channelId: string, seatId: string): Promise<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
export declare function removeChannelMember(tx: Tx, channelId: string, seatId: string): Promise<{
    id: string;
    archetype: "backstage" | "private" | "public" | "ruling";
    members: string[];
    metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
    capabilitiesRequired: string[];
    headMsgSeq: number;
    createdAt: number;
}>;
//# sourceMappingURL=seats.d.ts.map