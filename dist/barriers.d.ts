import type { Tx } from "@earendil-works/pi-durable";
import { type Catalog } from "./persistence.ts";
import { type MuxMessageDoc, type MuxSeatsDoc, type SeatFaultRecord, type WaitForMessagesOptions, type WaitForMessagesResult } from "./schemas.ts";
export declare function messageOf(tx: Tx, key: string): Promise<{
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
type Event = {
    fault: SeatFaultRecord;
} | {
    message: MuxMessageDoc;
    recipients: readonly string[];
};
/** Stage every signal read together before Pi turns any delivery into a task write. */
export declare function advance(tx: Tx, index: Catalog, seats: MuxSeatsDoc, now: number, events: Event[]): Promise<{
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
}[]>;
export declare function reportSeatFault(tx: Tx, fault: SeatFaultRecord): Promise<{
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
}[]>;
export declare function waitForMessages(tx: Tx, input: WaitForMessagesOptions): Promise<WaitForMessagesResult>;
export {};
//# sourceMappingURL=barriers.d.ts.map