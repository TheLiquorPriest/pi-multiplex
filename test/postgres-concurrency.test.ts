import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession } from "@earendil-works/pi-durable";
import { forkSessionLineage, MuxBarrierDocFamily, postChannelMessage, readMultiplexView, reportSeatFault } from "../src/index.ts";
import { benchmark, ctx, fault, room, wait } from "./support.ts";
import { PgStorage, postgresCluster } from "./postgres.ts";

test("PostgreSQL commits concurrent sends and park races, restores on reopen and pins fork cutoffs", { timeout: 30000 }, async () => {
  await postgresCluster(async sql => {
    const root = await PgStorage.open(sql, "root");
    const { session } = await room(root);
    const send = (fromSeatId: string, payload: number) => session.commit(tx => postChannelMessage(tx, {
      channelId: "room", fromSeatId, payload, delivery: "wake", toSeatIds: ["b"],
    }), ctx);
    const sent = await Promise.all(Array.from({ length: 20 }, (_, i) => send(i % 2 ? "c" : "a", i)));
    assert.deepEqual(sent.map(s => s.message.seq), Array.from({ length: 20 }, (_, i) => i + 1));
    const initial = await wait(session, { kind: "all" });
    assert.ok(initial.status === "ready" && initial.messages.length === 20);
    const options = { viewerSeatId: "b", sessionId: "root", limit: 12 };
    const snapshot = await readMultiplexView(root, options);
    assert.deepEqual(snapshot.messages.map(m => m.seq), Array.from({ length: 12 }, (_, i) => i + 9));
    await benchmark("PostgreSQL readMultiplexView", () => readMultiplexView(root, options));
    const child = await PgStorage.open(sql, "fork");
    const branch = createSession(child);
    const [row] = await sql`select max(seq) as cut from journal where tenant='root'`;
    let serial = 0;
    await benchmark("PostgreSQL forkSessionLineage", async () => {
      const sessionId = `fork-${++serial}`;
      const fresh = createSession(await PgStorage.open(sql, sessionId));
      await fresh.commit(tx => forkSessionLineage(tx, {
        sessionId, parentSessionId: "root", forkSeq: row.cut, parentAncestry: [],
      }), ctx);
      await fresh.close(ctx);
    });
    await branch.commit(tx => forkSessionLineage(tx, {
      sessionId: "fork", parentSessionId: "root", forkSeq: row.cut, parentAncestry: [],
    }), ctx);
    const [late] = await Promise.all([wait(session, { kind: "any" }), send("a", 21)]);
    assert.ok(late.status === "parked");
    assert.equal((await session.snapshot(MuxBarrierDocFamily, late.barrier.id, ctx))?.status, "satisfied");
    assert.equal((await wait(session, { kind: "any" })).status, "ready");
    const [, early] = await Promise.all([send("c", 22), wait(session, { kind: "any" })]);
    assert.ok(early.status === "ready");
    assert.deepEqual(early.messages.map(msg => msg.payload), [22]);
    const [parked, failed] = await Promise.all([
      wait(session, { kind: "all" }), session.commit(tx => reportSeatFault(tx, fault("c")), ctx),
    ]);
    assert.ok(parked.status === "parked");
    assert.deepEqual(failed.map(b => b.id), [parked.barrier.id]);
    await session.close(ctx);
    const reopened = await PgStorage.open(sql, "root");
    const stores = new Map([["root", reopened], ["fork", child]]);
    assert.deepEqual(await readMultiplexView(stores, { ...options, sessionId: "fork" }), snapshot);
    const latest = await readMultiplexView(reopened, options);
    assert.equal(latest.messages.at(-1)?.seq, 22);
    assert.ok(latest.coordinationSummary.includes("Seat C paused (auth expired)"));
    const restored = createSession(reopened);
    assert.equal((await wait(restored, { kind: "all" })).status, "faulted");
    await restored.close(ctx);
    await branch.close(ctx);
  });
});
