import assert from "node:assert/strict";
import { test } from "node:test";
import { createModels } from "@earendil-works/pi-ai/models";
import { compile } from "@earendil-works/pi-schema";
import {
  createRegistry, createSession, defineTask, Harness, MemoryStorage, type Session, type Storage, type Tx,
} from "@earendil-works/pi-durable";
import * as m from "../src/index.ts";
import { benchmark, ctx, fault, room, setup, wait } from "./support.ts";

const base = { sessionId: "root", viewerSeatId: "b" };
const post = (session: Session, fromSeatId = "a", delivery: m.MuxDeliveryMode = "wake") =>
  session.commit(tx => m.postChannelMessage(tx, { channelId: "room", fromSeatId, payload: fromSeatId, delivery }), ctx);

test("seat turns use isolated monotonic keys and real session family addresses", async () => {
  const { storage, session } = await room();
  for (const [i, targetSeatId] of ["c", "b", "a"].entries()) {
    const park = await session.commit(tx => m.parkSeatTurn(tx, { targetSeatId, kind: "approval", prompt: "Proceed?" }), ctx);
    assert.deepEqual(park.signals, [m.SeatTurnSignal.key(`seat:${targetSeatId}:turn:${i + 1}`)]);
    assert.equal(park.checkpoint.targetSeatId, targetSeatId);
    assert.equal((await session.snapshot(m.MuxSeatsDocToken, "roster", ctx))?.seats[targetSeatId].status, "parked");
  }
  assert.ok(await storage.findDocument({ kind: "mux.lineage", scope: { kind: "session" }, key: "header" }, "current", ctx));
  assert.equal(compile(m.MuxMessageDocSchema).check({ payload: BigInt(5) }), false);
  const validator = compile(m.JsonValueSchema);
  assert.ok(validator.check({ a: [null, 7, {}, { b: false }] }));
  assert.equal(validator.check({ a: [() => 1] }), false);
  assert.equal(compile(m.MuxBarrierModeSchema).check({ kind: "quorum", count: 0 }), false);
  await session.close(ctx);
});

test("membranes combine membership, deny, allow, capabilities and omission", () => {
  const seat: m.MuxSeatRecord = { id: "a", name: "A", kind: "human", status: "idle", capabilities: ["read"] };
  assert.equal(m.canSeatObserve(seat, { denySeats: ["a"], allowSeats: ["a"] }), false);
  assert.equal(m.canSeatObserve(seat, { allowSeats: [] }), false);
  assert.equal(m.canSeatObserve(seat, { requireCapabilities: ["read", "write"] }), false);
  assert.equal(m.canSeatObserve(seat, { requireCapabilities: ["read"] }), true);
  assert.equal(m.projectPayload("hide", seat, () => null), null);
  assert.equal(m.projectPayload("show", seat, (p, s) => p + s.id), "showa");
});

test("existing unread beats park, directed replies only wake their intended waiter, keys never repeat", async () => {
  const { session } = await room();
  await post(session, "a", "passive");
  const ready = await wait(session, { kind: "any" });
  assert.ok(ready.status === "ready");
  assert.deepEqual(ready.messages.map(m => m.seq), [1]);
  assert.equal((await session.snapshot(m.MuxSeatsDocToken, "roster", ctx))?.waitSeq, 0);
  const next = await wait(session, { kind: "any" });
  assert.ok(next.status === "parked");
  assert.equal(next.barrier.signalKey, "mux.wait:1");
  assert.deepEqual(next.park.signals, [m.MuxWaitSignal.key("mux.wait:1"), m.SeatFaultSignal.key("mux.wait:1")]);
  const barrier = () => session.snapshot(m.MuxBarrierDocFamily, next.barrier.id, ctx);
  await session.commit(tx => m.postChannelMessage(tx, {
    channelId: "room", fromSeatId: "a", toSeatIds: ["c"], delivery: "wake", payload: "private",
  }), ctx);
  assert.equal((await barrier())?.status, "waiting");
  await post(session);
  assert.equal((await barrier())?.status, "satisfied");
  const resumed = await wait(session, { kind: "any" });
  assert.ok(resumed.status === "ready");
  assert.deepEqual(resumed.messages.map(m => m.seq), [3]);
  const again = await wait(session, { kind: "any" });
  assert.ok(again.status === "parked");
  assert.ok(Number(again.barrier.signalKey.split(":")[1]) > 1);
  await session.close(ctx);
});

test("partial answers count distinct senders and faults unblock only impossible barriers", async () => {
  const { session } = await room();
  await post(session, "a", "passive");
  await post(session, "a", "passive");
  const all = await wait(session, { kind: "all" });
  const quorum = await wait(session, { kind: "quorum", count: 2 });
  assert.ok(all.status === "parked" && quorum.status === "parked");
  assert.deepEqual(quorum.barrier.satisfiedBy, ["a"]);
  assert.equal((await session.commit(tx => m.reportSeatFault(tx, fault("a")), ctx)).length, 0);
  const failed = await session.commit(tx => m.reportSeatFault(tx, fault("c")), ctx);
  assert.deepEqual(failed.map(b => b.id), [all.barrier.id, quorum.barrier.id]);
  assert.equal((await wait(session, { kind: "all" })).status, "faulted");
  assert.equal((await wait(session, { kind: "quorum", count: 2 })).status, "faulted");
  assert.equal((await wait(session, { kind: "any" })).status, "ready");
  assert.equal((await wait(session, { kind: "any" })).status, "faulted");
  await session.commit(tx => m.updateSeatStatus(tx, "a", "running"), ctx);
  const any = await wait(session, { kind: "any" });
  assert.ok(any.status === "parked");
  assert.equal((await session.commit(tx => m.reportSeatFault(tx, fault("a")), ctx)).length, 1);
  await session.close(ctx);
});

test("real Harness sleepers consume MuxWaitSignal and fan-out SeatFaultSignal", { timeout: 5000 }, async () => {
  type State = { phase: "park" } | { phase: "read"; key: string };
  const pending: (() => void)[] = [];
  const task = defineTask<string, State, string>({
    name: "barrier", version: 1, initial: () => ({ phase: "park" }),
    phases: {
      async park(task, runtime, context) {
        await runtime.commit(async tx => {
          const result = await m.waitForMessages(tx, {
            seatId: task.input, channelId: "room", fromSeats: ["a"], mode: { kind: "any" }, taskId: runtime.taskId,
          });
          assert.ok(result.status === "parked");
          return { status: "sleeping", signals: result.park.signals, checkpoint: { phase: "read", key: result.barrier.signalKey } };
        }, context);
        pending.shift()!();
      },
      async read(task, runtime, context) {
        const { key } = task.state.checkpoint;
        const wake = task.state.wake;
        assert.ok(wake?.reason === "signal");
        const result = wake.signal === m.SeatFaultSignal.name
          ? await runtime.readSignal(m.SeatFaultSignal, key, context)
          : await runtime.readSignal(m.MuxWaitSignal, key, context);
        assert.ok(result?.kind === "value");
        await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: wake.signal } }), context);
      },
    },
    async abort(_, runtime, context) {
      await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
    },
  });
  const registry = createRegistry();
  registry.install({ name: "rooms", tasks: [task] });
  const harness = await Harness.open(new MemoryStorage(), { registry, models: createModels() }, ctx);
  try {
    const root = await harness.root(ctx);
    await harness.commit(tx => setup(tx), ctx);
    harness.resume();
    async function sleeper(id: string) {
      const parked = new Promise<void>(resolve => pending.push(resolve));
      const taskId = await root.commit(tx => tx.createTask(task, id, { ownership: { kind: "conversation" } }), ctx);
      await parked;
      return taskId;
    }
    const first = await sleeper("b");
    await post(harness);
    assert.equal((await harness.waitForTask(first, ctx)).state.outcome.result, "mux.wait");
    await wait(harness, { kind: "any" });
    const ids = [await sleeper("b"), await sleeper("b")];
    await harness.commit(tx => m.reportSeatFault(tx, fault("a")), ctx);
    for (const id of ids) assert.equal((await harness.waitForTask(id, ctx)).state.outcome.result, "mux.seat.fault");
  } finally { await harness.close(ctx); }
});

test("bounded map preserves order, rejects failures, and stops scheduling on abort", async () => {
  let peak = 0, active = 0;
  const results = await m.mapParallel([4, 3, 1, 2], async delay => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, delay));
    active--;
    return delay * 2;
  }, { maxConcurrency: 2 });
  assert.deepEqual(results, [8, 6, 2, 4]);
  assert.equal(peak, 2);
  const controller = new AbortController();
  const seen: number[] = [];
  await assert.rejects(m.mapParallel([1, 2, 3, 4], async n => {
    seen.push(n);
    if (n === 2) controller.abort(new Error("stop"));
  }, { maxConcurrency: 2, signal: controller.signal }), /stop/);
  assert.deepEqual(seen, [1, 2]);
  await assert.rejects(m.mapParallel([1], async () => { throw new Error("failed"); }, { maxConcurrency: 1 }), /failed/);
});

test("wake and steer route by kind, passive stays quiet, named stages drain once per recipient", async () => {
  const { session } = await room();
  const calls: string[] = [];
  const send = (delivery: m.MuxDeliveryMode, stage?: string) => session.commit(tx => m.postChannelMessage(tx, {
    channelId: "room", fromSeatId: "b", delivery, stage, payload: { delivery },
    wakeConversation: (s, msg) => calls.push(`${s.id}:${msg.delivery}`),
    deliverSignal: (_, park) => calls.push(park.signals[0].key),
  }), ctx);
  await send("wake");
  await send("steer");
  await send("passive");
  await send("staged", "review");
  await send("staged", "later");
  assert.deepEqual(calls, ["a:wake", "seat:c:turn:1", "a:steer", "seat:c:turn:2"]);
  const queues = await Promise.all([1, 2].map(() => m.drainStage(session, { stage: "review", seatIds: ["a"] })));
  assert.deepEqual(queues.flat().map(m => [m.seq, m.toSeatIds]), [[4, ["a"]]]);
  assert.deepEqual((await m.drainStage(session, { stage: "review" })).map(m => m.toSeatIds), [["c"]]);
  assert.deepEqual((await m.drainStage(session, { stage: "later" })).map(m => m.seq), [5]);
  await assert.rejects(send("staged"), /stage/);
  await assert.rejects(session.commit(tx => m.postChannelMessage(tx, {
    fromSeatId: "c", channelId: "room", payload: "rollback", delivery: "wake",
    wakeConversation() { throw new Error("failed admission"); },
  }), ctx), /failed admission/);
  assert.equal((await session.snapshot(m.MuxChannelDocFamily, "room", ctx))?.headMsgSeq, 5);
  await session.close(ctx);
});

const create = (tx: Tx, artifactId = "paper", membrane: m.MuxArtifactDoc["membrane"] = {}) =>
  m.mutateMuxArtifact(tx, { action: "create", artifactId, kind: "document", membrane });
const upsert = (tx: Tx, partId: string, afterPartId?: string) => m.mutateMuxArtifact(tx, {
  action: "upsertPart", partId, artifactId: "paper", authorSeatId: "a", content: partId, afterPartId,
});

test("multi-part CAS detects stale writes, preserves release ordering, and invalidates approval on amendment", async () => {
  const { session } = await room();
  const mutate = (action: m.MuxArtifactAction) => session.commit(tx => m.mutateMuxArtifact(tx, action), ctx);
  const artifactId = "paper";
  const third = await session.commit(async tx => {
    await create(tx);
    await upsert(tx, "one");
    await upsert(tx, "three");
    return upsert(tx, "two", "one");
  }, ctx);
  assert.ok(third.ok);
  assert.deepEqual(third.artifact.partOrder, ["one", "two", "three"]);
  const edit = { action: "editPart", artifactId, partId: "two", content: "edited", expectedPartRevision: 1 } as const;
  const [a, b] = await Promise.all([mutate(edit), mutate(edit)]);
  assert.ok(a.ok && a.part?.revision === 2);
  assert.deepEqual(b, { ok: false, error: "conflict_revision", currentRevision: 2 });
  assert.deepEqual(await mutate({ action: "lock", artifactId, seatId: "a", expectedRevision: 1 }),
    { ok: false, error: "conflict_revision", currentRevision: 5 });
  assert.ok((await mutate({ action: "releaseThrough", artifactId, partId: "two" })).ok);
  assert.deepEqual(await mutate({ action: "releaseThrough", artifactId, partId: "one" }),
    { ok: false, error: "non_monotonic_release" });
  for (const seatId of ["a", "a", "c"]) await mutate({ action: "signOff", artifactId, seatId });
  const lock = await mutate({ action: "lock", artifactId, seatId: "a" });
  assert.ok(lock.ok);
  assert.deepEqual(lock.artifact.signOffs, ["a", "c"]);
  assert.deepEqual(m.requireSignOff(lock.artifact, ["a", "b"]), { ok: false, missing: ["b"] });
  assert.equal(m.requireSignOff(lock.artifact, ["a", "c"]).ok, true);
  assert.deepEqual(m.requireLocked(lock.artifact), { ok: true, lockedBy: "a" });
  assert.deepEqual(await mutate(edit), { ok: false, error: "locked" });
  const amend = { action: "amend", artifactId, reason: "fix typo", expectedRevision: 10 } as const;
  assert.deepEqual(await mutate({ ...amend, expectedRevision: 9 }),
    { ok: false, error: "conflict_revision", currentRevision: 10 });
  const changed = await mutate(amend);
  assert.ok(changed.ok && !m.requireLocked(changed.artifact).ok);
  assert.deepEqual(changed.artifact.signOffs, []);
  assert.ok((await mutate({ ...edit, expectedPartRevision: 2 })).ok);
  await session.close(ctx);
});

test("concurrent room topology, projected messages and artifacts, visible barriers and plain summaries", async () => {
  const { session, storage } = await room();
  for (const archetype of ["private", "backstage", "ruling"] as const) {
    await session.commit(tx => m.createChannel(tx, {
      id: archetype, archetype, members: archetype === "private" ? ["a", "c"] : ["a", "b", "c"],
      capabilitiesRequired: archetype === "private" ? [] : ["admin"],
    }), ctx);
  }
  const send = (channelId: string, payload: string, toSeatIds?: string[]) =>
    session.commit(tx => m.postChannelMessage(tx, { channelId, fromSeatId: "a", payload, delivery: "passive", toSeatIds }), ctx);
  const results = await Promise.all(["private", "backstage", "room", "ruling"].map(id => send(id, id)));
  assert.ok(results.every(r => r.message.seq === 1));
  await session.commit(tx => m.addChannelMember(tx, "private", "b"), ctx);
  await session.commit(tx => m.removeChannelMember(tx, "private", "b"), ctx);
  await assert.rejects(session.commit(tx => m.postChannelMessage(tx, {
    channelId: "backstage", fromSeatId: "b", delivery: "passive", payload: "no access",
  }), ctx), /access/);
  await session.commit(async tx => {
    await create(tx, "hidden", { denySeats: ["b"] });
    await create(tx, "redacted");
    await create(tx);
    await upsert(tx, "section");
    await m.mutateMuxArtifact(tx, { action: "lock", artifactId: "paper", seatId: "a" });
  }, ctx);
  await send("room", "redacted");
  await send("room", "direct-secret", ["c"]);
  const parked = await wait(session, { kind: "all" });
  assert.equal(parked.status, "parked");
  const options: m.ReadMultiplexViewOptions = {
    ...base, projector: item => ("payload" in item ? item.payload : item.id) === "redacted" ? null : item,
  };
  const view = await m.readMultiplexView(storage, options);
  assert.ok(compile(m.ReadMultiplexViewResultSchema).check(view));
  assert.deepEqual(view.messages.map(m => m.payload), ["room"]);
  assert.deepEqual(view.visibleChannels.map(c => [c.id, c.headMsgSeq]), [["room", 1]]);
  assert.deepEqual(view.artifacts.map(a => a.parts[0].content), ["section"]);
  assert.deepEqual(view.coordinationSummary, ["Seat B waiting on Seat A & Seat C (1/2 answered)", "Seat A running", "Artifact 'paper' locked by Seat A"]);
  assert.doesNotMatch(JSON.stringify(view), /mux\.wait:|backstage|private|ruling|redacted|hidden|direct-secret/);
  await send("room", "later");
  const next = await m.readMultiplexView(storage, options);
  assert.deepEqual(next.messages.map(msg => [msg.seq, msg.payload]), [[1, "room"], [2, "later"]]);
  assert.equal(next.visibleChannels[0].headMsgSeq, 2);
  const before = await m.readMultiplexView(storage, { ...options, beforeSeq: 4, limit: 1 });
  assert.deepEqual(before.messages.map(msg => msg.payload), ["room"]);
  await benchmark("MemoryStorage readMultiplexView", () => m.readMultiplexView(storage, options));
  await session.close(ctx);
});

test("CoW historical overlays, compacted checkpoint, promotion and discard", async () => {
  const { session: root, storage } = await room();
  const stores = new Map<string, Storage>([["root", storage]]);
  await root.commit(async tx => { await create(tx); await upsert(tx, "start"); }, ctx);
  await post(root, "a", "passive");
  const record = await storage.findDocument({ scope: { kind: "session" }, kind: "mux.message", key: "room:1" }, "current", ctx);
  assert.ok(record);
  const cut = record.createdAt;
  let lineage = (await root.snapshot(m.MuxLineageDocToken, "header", ctx))!;
  const sessions: Session[] = [];
  for (let i = 0; i < 10; i++) {
    const member = new MemoryStorage();
    const sessionId = `branch-${i}`;
    const session = createSession(member);
    sessions.push(session);
    stores.set(sessionId, member);
    lineage = await session.commit(tx => m.forkSessionLineage(tx, {
      sessionId, parentSessionId: lineage.sessionId, parentAncestry: lineage.ancestry, forkSeq: i === 0 ? cut : 1,
    }), ctx);
    assert.equal((await member.scanDocuments({ scope: { kind: "session" }, at: "current" }, 10, undefined, ctx)).items.length, 1);
  }
  await post(root, "c", "passive");
  const resolve = (id: string) => stores.get(id);
  const options = { ...base, sessionId: lineage.sessionId };
  const child = sessions[9];
  const old = await m.readMultiplexView(resolve, options);
  assert.deepEqual(old.messages.map(m => m.payload), ["a"]);
  const compacted = await m.compactLineageBase(stores, lineage.sessionId, ctx, { session: child });
  assert.equal(compacted.ancestry.length, 1);
  assert.equal(compacted.baseCheckpointSessionId, compacted.ancestry[0].sessionId);
  assert.deepEqual(await m.readMultiplexView(resolve, options), old);
  await child.commit(async tx => {
    await m.bindLineage(tx, stores);
    await upsert(tx, "second");
    await m.postChannelMessage(tx, { channelId: "room", fromSeatId: "b", delivery: "passive", payload: "local" });
    await m.waitForMessages(tx, { seatId: "c", fromSeats: ["b"], channelId: "room", mode: { kind: "any" } });
    await m.waitForMessages(tx, { seatId: "c", fromSeats: ["b"], channelId: "room", mode: { kind: "any" } });
  }, ctx);
  const doc = await m.resolveLineageDocument<m.MuxChannelDoc>(stores, compacted, { kind: "mux.channel", key: "room" }, ctx);
  assert.equal(doc?.headMsgSeq, 2);
  assert.deepEqual((await m.readMultiplexView(stores, options)).messages.map(m => m.payload), ["a", "local"]);
  assert.deepEqual((await m.readMultiplexView(storage, base)).messages.map(m => m.payload), ["a", "c"]);
  const promotion = { fromSessionId: lineage.sessionId, toSessionId: "root", artifactIds: ["paper"] };
  const refreshed = await m.compactLineageBase(stores, lineage.sessionId, ctx, { session: child, force: true });
  const checkpoint = stores.get(refreshed.baseCheckpointSessionId!)!;
  assert.ok(await checkpoint.findDocument({ scope: { kind: "session" }, kind: "mux.artifact.part", key: "paper:second" }, "current", ctx));
  await assert.rejects(root.commit(tx => m.promoteArtifacts(stores, tx, { ...promotion, artifactIds: ["paper", "missing"] }), ctx));
  assert.equal((await m.readMultiplexView(storage, base)).artifacts[0].parts.length, 1);
  await root.commit(tx => m.promoteArtifacts(stores, tx, { ...promotion, transform: a => ({ ...a, kind: "published" }) }), ctx);
  const published = (await m.readMultiplexView(storage, base)).artifacts[0];
  assert.equal(published.kind, "published");
  assert.deepEqual(published.parts.map(p => p.content), ["start", "second"]);
  await child.commit(tx => m.discardBranch(tx, lineage.sessionId), ctx);
  assert.equal((await child.snapshot(m.MuxLineageDocToken, "header", ctx))?.disposition, "discarded");
  for (const kind of ["mux.barrier", "mux.cursor"]) {
    const page = await stores.get(lineage.sessionId)!.scanDocuments({ scope: { kind: "session" }, at: "current", kind }, 10, undefined, ctx);
    assert.deepEqual(page.items, []);
  }
  await Promise.all([...sessions, root].map(s => s.close(ctx)));
  await stores.get(compacted.baseCheckpointSessionId!)!.close(ctx);
  await checkpoint.close(ctx);
});

test("fork writes one header within the warm latency budget", async () => {
  await benchmark("MemoryStorage forkSessionLineage", async () => {
    const session = createSession(new MemoryStorage());
    await session.commit(tx => m.forkSessionLineage(tx, {
      sessionId: "child", parentSessionId: "root", parentAncestry: [], forkSeq: 10000,
    }), ctx);
    await session.close(ctx);
  });
});

test("Pi conversation accepts a wake atomically, with steer explicitly confined to a live run", async () => {
  const storage = new MemoryStorage();
  const harness = await Harness.open(storage, { registry: createRegistry(), models: createModels() }, ctx);
  try {
    const root = await harness.root(ctx);
    await harness.commit(tx => setup(tx), ctx);
    const sent = await harness.commit(tx => m.postChannelMessage(tx, {
      channelId: "room", fromSeatId: "b", toSeatIds: ["a"], delivery: "wake", payload: "ready",
      wakeConversation: (_seat, _msg, tx, input) => root.admit(tx, input),
    }), ctx);
    const request = sent.admissions[0].input;
    const submitted = await storage.submissionByRequest(root.id, request.requestId!, ctx);
    assert.equal(submitted?.type, "input");
    const steer = await harness.commit(tx => m.postChannelMessage(tx, {
      channelId: "room", fromSeatId: "c", toSeatIds: ["a"], delivery: "steer", payload: "change",
    }), ctx);
    assert.equal(steer.admissions[0].input.whenBusy, "steer");
    assert.equal(steer.admissions[0].input.whenIdle, "reject");
  } finally { await harness.close(ctx); }
});

test("staged deliveries wait for drain and a deadline retires the waiter before a late answer", async () => {
  const { session } = await room();
  const first = await wait(session, { kind: "any" });
  assert.ok(first.status === "parked");
  await session.commit(tx => m.postChannelMessage(tx, {
    channelId: "room", fromSeatId: "a", toSeatIds: ["b"], stage: "publish", delivery: "staged", payload: "held",
  }), ctx);
  const status = async (id: string) => (await session.snapshot(m.MuxBarrierDocFamily, id, ctx))?.status;
  assert.equal(await status(first.barrier.id), "waiting");
  await m.drainStage(session, { stage: "publish" });
  assert.equal(await status(first.barrier.id), "satisfied");
  assert.equal((await wait(session, { kind: "any" })).status, "ready");
  const second = await session.commit(tx => m.waitForMessages(tx, {
    seatId: "b", channelId: "room", mode: { kind: "any" }, timeoutMs: 5, now: 1,
  }), ctx);
  assert.ok(second.status === "parked");
  assert.equal(second.park.until, 6);
  await post(session, "c", "passive");
  assert.equal(await status(second.barrier.id), "timed_out");
  await session.close(ctx);
});

test("draining a staged message after a newer message was consumed preserves it exactly once", async () => {
  const { session, storage } = await room();
  await session.commit(tx => m.postChannelMessage(tx, {
    channelId: "room", fromSeatId: "a", toSeatIds: ["b"], delivery: "staged", payload: "held", stage: "later",
  }), ctx);
  await post(session, "c", "passive");
  assert.deepEqual((await m.readMultiplexView(storage, base)).messages.map(m => m.payload), ["c"]);
  const ready = await wait(session, { kind: "any" });
  assert.ok(ready.status === "ready");
  assert.deepEqual(ready.messages.map(m => m.payload), ["c"]);
  assert.equal((await wait(session, { kind: "any" })).status, "parked");
  await m.drainStage(session, { stage: "later" });
  assert.deepEqual((await m.readMultiplexView(storage, base)).messages.map(m => m.payload), ["held", "c"]);
  const held = await wait(session, { kind: "any" });
  assert.ok(held.status === "ready");
  assert.deepEqual(held.messages.map(m => m.payload), ["held"]);
  assert.equal((await wait(session, { kind: "any" })).status, "parked");
  await session.close(ctx);
});

test("all and quorum wait for distinct responders, including partial replies before parking", async () => {
  const { session } = await room();
  await post(session, "a", "passive");
  const all = await wait(session, { kind: "all" });
  const quorum = await wait(session, { kind: "quorum", count: 2 });
  assert.ok(all.status === "parked" && quorum.status === "parked");
  await post(session, "a");
  for (const b of [all.barrier, quorum.barrier]) {
    assert.equal((await session.snapshot(m.MuxBarrierDocFamily, b.id, ctx))?.status, "waiting");
  }
  await post(session, "c");
  for (const b of [all.barrier, quorum.barrier]) {
    const resolved = await session.snapshot(m.MuxBarrierDocFamily, b.id, ctx);
    assert.equal(resolved?.status, "satisfied");
    assert.deepEqual(resolved?.satisfiedBy, ["a", "c"]);
  }
  assert.equal((await wait(session, { kind: "quorum", count: 2 })).status, "ready");
  await session.close(ctx);
});

test("a membership change racing a read cannot mix a new message with an old grant", async () => {
  class InterleavedStorage extends MemoryStorage {
    afterStamp?: () => Promise<void>;
    override async findDocument(...args: Parameters<Storage["findDocument"]>) {
      const record = await super.findDocument(...args);
      if (args[0].kind === "mux.index" && args[0].key === "head" && this.afterStamp) {
        const change = this.afterStamp;
        this.afterStamp = undefined;
        await change();
      }
      return record;
    }
  }
  const storage = new InterleavedStorage();
  const { session } = await room(storage);
  await post(session, "a", "passive");
  storage.afterStamp = async () => {
    await session.commit(async tx => {
      await m.removeChannelMember(tx, "room", "b");
      await m.postChannelMessage(tx, { channelId: "room", fromSeatId: "a", payload: "new", delivery: "passive" });
    }, ctx);
  };
  const during = await m.readMultiplexView(storage, base);
  assert.deepEqual(during.messages.map(m => m.payload), ["a"]);
  const after = await m.readMultiplexView(storage, base);
  assert.deepEqual(after.visibleChannels, []);
  assert.deepEqual(after.messages, []);
  await session.close(ctx);
});
