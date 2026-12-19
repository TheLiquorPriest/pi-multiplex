import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

test("fresh tarball resolves all compiled ESM entrypoints and singleton peers in Node", { timeout: 30000 }, () => {
  const cwd = mkdtempSync(join(tmpdir(), "mux-package-"));
  try {
    execFileSync("bun", ["run", "build"], { stdio: "pipe" });
    execFileSync("bun", ["pm", "pack", "--destination", cwd, "--quiet"]);
    const dir = join(cwd, "node_modules", "pi-multiplex");
    mkdirSync(dir, { recursive: true });
    execFileSync("tar", ["-xzf", join(cwd, "pi-multiplex-1.0.0.tgz"), "--strip-components=1", "-C", dir]);
    symlinkSync(resolve("node_modules/@earendil-works"), join(cwd, "node_modules", "@earendil-works"), "dir");
    const script = `
      import assert from "node:assert/strict";
      import * as mux from "pi-multiplex";
      import * as schemas from "pi-multiplex/schemas";
      import * as read from "pi-multiplex/read-plane";
      import { compile } from "@earendil-works/pi-schema";
      import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
      import { createSession, MemoryStorage } from "@earendil-works/pi-durable";
      const inside = import.meta.resolve("pi-multiplex");
      for (const dep of ["pi-durable","chord","pi-schema","pi-telemetry"]) {
        const name = "@earendil-works/"+dep;
        assert.equal(await import(import.meta.resolve(name,inside)), await import(name));
      }
      for (const name of ["pi-multiplex", "pi-multiplex/schemas", "pi-multiplex/read-plane"])
        assert.match(import.meta.resolve(name), /\\/dist\\/[^/]+\\.js$/);
      for (const api of [schemas,read]) for (const [key,value] of Object.entries(api)) assert.equal(mux[key],value);
      for (const method of ["forkSessionLineage","bindLineage","promoteArtifacts","discardBranch","compactLineageBase",
        "mutateMuxArtifact","requireSignOff","requireLocked","parkSeatTurn","canSeatObserve","canSeatObserveChannel",
        "projectPayload","mapParallel","createChannel","addChannelMember","removeChannelMember","reportSeatFault",
        "postChannelMessage","waitForMessages","drainStage","updateSeatStatus"]) assert.equal(typeof mux[method],"function");
      const storage = new MemoryStorage();
      const session = createSession(storage);
      await session.commit(async tx => {
        await mux.initSessionLineage(tx,{sessionId:"demo"});
        await mux.registerSeat(tx,{id:"a",name:"A",kind:"human"});
      }, BACKGROUND_CONTEXT);
      const view = await read.readMultiplexView(storage, { sessionId:"demo", viewerSeatId:"a" });
      assert.ok(compile(schemas.ReadMultiplexViewResultSchema).check(view));
      assert.deepEqual(view.coordinationSummary, ["All seats idle"]);
      await session.close(BACKGROUND_CONTEXT);
      console.log(process.version);
    `;
    const version = execFileSync("node", ["--input-type=module", "--experimental-import-meta-resolve", "-e", script], { cwd, encoding: "utf8" });
    assert.match(version, /^v\d+\./);
    console.log(`tarball consumer ${version.trim()}`);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
