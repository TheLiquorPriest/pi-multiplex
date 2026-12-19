import { defineDocFamily, defineSignal } from "@earendil-works/pi-durable";
import { compile } from "@earendil-works/pi-schema";
import { MuxArtifactDocSchema, MuxArtifactPartDocSchema, MuxBarrierDocSchema, MuxChannelDocSchema, MuxCursorDocSchema, MuxLineageDocSchema, MuxMessageDocSchema, MuxSeatsDocSchema, MuxStageDocSchema, MuxWaitWakePayloadSchema, SeatFaultSignalPayloadSchema, SeatTurnSignalPayloadSchema, } from "./schemas.js";
export function muxFamily(kind, schema) {
    const validator = compile(schema);
    function parse(value) {
        if (validator.check(value))
            return value;
        throw new TypeError(`${kind} ${JSON.stringify(validator.errors(value))}`);
    }
    const token = defineDocFamily({
        kind, scope: "session", version: 1, family: true,
        initial(seed) {
            if (seed === null)
                throw new Error(`Missing ${kind}`);
            return parse(seed);
        },
        checkpointWhen(value, _, info) {
            parse(value);
            return info.deltasSinceBase >= 31;
        },
    });
    return { ...token, parse };
}
export const MuxLineageDocToken = muxFamily("mux.lineage", MuxLineageDocSchema);
export const MuxSeatsDocToken = muxFamily("mux.seats", MuxSeatsDocSchema);
export const MuxChannelDocFamily = muxFamily("mux.channel", MuxChannelDocSchema);
export const MuxMessageDocFamily = muxFamily("mux.message", MuxMessageDocSchema);
export const MuxCursorDocFamily = muxFamily("mux.cursor", MuxCursorDocSchema);
export const MuxStageDocFamily = muxFamily("mux.stage", MuxStageDocSchema);
export const MuxArtifactDocFamily = muxFamily("mux.artifact", MuxArtifactDocSchema);
export const MuxArtifactPartDocFamily = muxFamily("mux.artifact.part", MuxArtifactPartDocSchema);
export const MuxBarrierDocFamily = muxFamily("mux.barrier", MuxBarrierDocSchema);
export const SeatTurnSignal = defineSignal({ name: "mux.seat.turn", version: 1, schema: SeatTurnSignalPayloadSchema });
export const SeatFaultSignal = defineSignal({ name: "mux.seat.fault", version: 1, schema: SeatFaultSignalPayloadSchema });
export const MuxWaitSignal = defineSignal({ name: "mux.wait", version: 1, schema: MuxWaitWakePayloadSchema });
//# sourceMappingURL=docs.js.map