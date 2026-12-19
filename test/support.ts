import { strict as assert } from "node:assert";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createSession, MemoryStorage, type Session, type Storage, type Tx } from "@earendil-works/pi-durable";
import {
  createChannel, initSessionLineage, registerSeat, waitForMessages, type MuxBarrierMode, type SeatFaultRecord,
} from "../src/index.ts";

export { ctx };
export const fault = (seatId: string): SeatFaultRecord => ({
  seatId, code: "auth_expired", at: Date.now(), message: "Session ended", retryable: true,
});
export async function setup(tx: Tx, sessionId = "root") {
  await initSessionLineage(tx, { sessionId });
  await registerSeat(tx, { id: "a", name: "A", kind: "pi_agent", status: "running", capabilities: ["admin"] });
  await registerSeat(tx, { id: "b", name: "B", kind: "human" });
  await registerSeat(tx, { id: "c", name: "C", kind: "external" });
  await createChannel(tx, { id: "room", archetype: "public", members: ["a", "b", "c"] });
}

export async function room(storage: Storage = new MemoryStorage()) {
  const session = createSession(storage);
  await session.commit(tx => setup(tx), ctx);
  return { session, storage };
}

export function wait(session: Session, mode: MuxBarrierMode, fromSeats = ["a", "c"]) {
  return session.commit(tx => waitForMessages(tx, { seatId: "b", channelId: "room", mode, fromSeats }), ctx);
}

export async function benchmark(label: string, run: () => Promise<unknown>) {
  for (let i = 0; i < 5; i++) await run();
  const ms = [];
  for (let i = 0; i < 31; i++) {
    const start = performance.now();
    await run();
    ms.push(performance.now() - start);
  }
  ms.sort((a, b) => a - b);
  console.log(`${label} warm n=31 p50=${ms[15].toFixed(3)} ms p95=${ms[29].toFixed(3)} ms`);
  assert.ok(ms[29] < 5, `${label} warm p95 was ${ms[29]} ms`);
}
