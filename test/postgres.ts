import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import type { Context } from "@earendil-works/chord/context";
import { applyImmutable } from "@earendil-works/chord/delta";
import {
  MemoryStorage, StorageRequestError, type CommitResult, type Cursor, type DocumentAddress, type DocumentId,
  type DocumentPoint, type DocumentQuery, type DocumentRecord, type Page, type Seq, type StorageWrite,
  type StoredDocument,
} from "@earendil-works/pi-durable";

export async function postgresCluster(run: (sql: postgres.Sql) => Promise<void>) {
  const bin = process.env.RPH_PG_BIN || join(homedir(), ".local/share/rpe/pg-bin/17.12.0-aarch64-apple-darwin/bin");
  const dir = mkdtempSync(join(tmpdir(), "mux-pg-"));
  const data = join(dir, "data");
  try {
    execFileSync(join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"]);
    const server = spawn(join(bin, "postgres"), ["-D", data, "-k", dir, "-h", "", "-p", "5432"],
      { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LC_ALL: "C" } });
    let log = "";
    const exited = new Promise<number | null>(resolve => server.once("close", resolve));
    const sql = postgres({ host: dir, port: 5432, user: "postgres", database: "postgres", max: 2, ssl: false });
    try {
      await new Promise<void>((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error("PostgreSQL startup timeout")), 10000);
        server.once("error", reject);
        server.stderr.on("data", data => {
          log += data;
          if (log.includes("ready to accept connections")) {
            clearTimeout(deadline);
            resolve();
          }
        });
        server.once("close", () => { clearTimeout(deadline); reject(new Error(log)); });
      });
      await sql`create table journal (
        tenant text, seq integer, writes jsonb not null, primary key(tenant, seq))`;
      await sql`create table documents (
        tenant text, id integer, scope jsonb, kind text, key text, created integer, retired integer,
        record jsonb not null, primary key(tenant,id))`;
      await sql`create unique index live on documents(tenant,scope,kind,key) where retired is null`;
      await sql`create index membership on documents(tenant,scope,kind,key,created)`;
      await sql`create table revisions (
        tenant text, id integer, seq integer, version integer, value jsonb not null, primary key(tenant,id,seq))`;
      await run(sql);
    } finally {
      try { await sql.end({ timeout: 1 }); }
      finally {
        if (server.exitCode === null) server.kill("SIGINT");
        if (await exited !== 0) throw new Error(log);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// PostgreSQL owns durable batches, address membership and all document reads.
// Replay through Pi's own commit engine for ID ownership, copy resolution,
// validation and non-document tables. One Session owns each journal.
export class PgStorage extends MemoryStorage {
  private sql: postgres.Sql;
  private tenant: string;
  private ended = false;

  private constructor(sql: postgres.Sql, tenant: string) {
    super();
    this.sql = sql;
    this.tenant = tenant;
  }

  static async open(sql: postgres.Sql, tenant: string) {
    const db = new PgStorage(sql, tenant);
    const rows = await sql<{ seq: Seq; writes: StorageWrite[] }[]>`
      select seq, writes from journal where tenant=${tenant} order by seq`;
    for (const row of rows) db.prepareCommit(row.writes, row.seq).apply();
    return db;
  }

  private check(ctx: Context) {
    if (this.ended) throw new Error("Storage closed");
    ctx.abortSignal?.throwIfAborted();
  }

  override async commit(batches: readonly (readonly StorageWrite[])[], receive: (i: number, seq: Seq) => void, ctx: Context): Promise<CommitResult> {
    this.check(ctx);
    const { tenant } = this;
    const receipts: Seq[] = [];
    try {
      for (const batch of batches) {
        let prepared;
        try { prepared = this.prepareCommit(batch); }
        catch (refused) { return { kind: "refused", stored: receipts.length, refused }; }
        const { seq, writes } = prepared;
        await this.sql.begin(async sql => {
          await sql`insert into journal values (${tenant}, ${seq}, ${JSON.stringify(writes)}::text::jsonb)`;
          for (const w of writes) {
            if (w.type === "document.retire") {
              await sql`update documents set retired=${seq}, record=record || jsonb_build_object('retiredAt',${seq}::int)
                where tenant=${tenant} and id=${w.id}`;
            } else if (w.type === "document.create" || w.type === "document.change") {
              const id = w.type === "document.create" ? w.record.id : w.id;
              if (w.type === "document.create") {
                const r = w.record;
                await sql`insert into documents values (${tenant},${id},${JSON.stringify(r.scope)}::text::jsonb,${r.kind},
                  ${r.key ?? null},${seq},null,${JSON.stringify({ ...r, createdAt: seq })}::text::jsonb)`;
              }
              const content = w.content;
              const value = content.kind === "base" ? content.value :
                applyImmutable((await super.document(id, "current", ctx))!.value, content.ops);
              await sql`insert into revisions values (${tenant},${id},${seq},${content.version},${JSON.stringify(value)}::text::jsonb)`;
            }
          }
        });
        receipts.push(prepared.apply());
      }
      return { kind: "stored", stored: receipts.length };
    } finally { receipts.forEach((seq, i) => receive(i, seq)); }
  }

  // Coalesce concurrent keys without caching any document or skipping a SQL read.
  private addresses = new Batch<DocumentAddress & { cutoff: number }, DocumentRecord>(async keys => {
    const { sql, tenant } = this;
    return sql<{ pos: number; value: DocumentRecord }[]>`
      select q.pos, d.record as value from
        jsonb_to_recordset(${JSON.stringify(keys)}::text::jsonb)
        as q(pos int, scope jsonb, kind text, key text, cutoff int)
      join documents d on d.tenant=${tenant} and d.scope=q.scope and d.kind=q.kind
        and coalesce(d.key,'')=coalesce(q.key,'')
        and d.created <= q.cutoff and (d.retired is null or d.retired > q.cutoff)`;
  });

  private values = new Batch<{ id: DocumentId; cutoff: number }, StoredDocument>(async keys => {
    const { sql, tenant } = this;
    return sql<{ pos: number; value: StoredDocument }[]>`
      select q.pos, jsonb_build_object('record',d.record,'value',r.value,
        'version',r.version,'deltasSinceBase',0) as value from
        jsonb_to_recordset(${JSON.stringify(keys)}::text::jsonb) as q(pos int, id int, cutoff int)
      join documents d on d.tenant=${tenant} and d.id=q.id and (d.retired is null or d.retired > q.cutoff)
      join lateral (select value,version from revisions
        where tenant=d.tenant and id=d.id and seq <= q.cutoff order by seq desc limit 1) r on true`;
  });

  override async findDocument(address: DocumentAddress, at: DocumentPoint, ctx: Context) {
    this.check(ctx);
    return this.addresses.read({ ...address, cutoff: at === "current" ? 2147483647 : at });
  }

  override async document(id: DocumentId, at: DocumentPoint, ctx: Context): Promise<StoredDocument | undefined> {
    this.check(ctx);
    return this.values.read({ id, cutoff: at === "current" ? 2147483647 : at });
  }

  override async scanDocuments(query: DocumentQuery, limit: number, cursor: Cursor | undefined, ctx: Context): Promise<Page<DocumentRecord, Cursor>> {
    this.check(ctx);
    const { sql, tenant } = this;
    if (cursor && (typeof cursor.id !== "number" || cursor.tenant !== tenant)) throw new StorageRequestError("Invalid cursor");
    const cutoff = query.at === "current" ? 2147483647 : query.at;
    const rows = await sql<{ record: DocumentRecord }[]>`
      select record from documents where tenant=${tenant} and scope=${JSON.stringify(query.scope)}::text::jsonb
      and (${query.kind ?? null}::text is null or kind=${query.kind ?? null}) and id > ${Number(cursor?.id ?? 0)}
      and created <= ${cutoff} and (retired is null or retired > ${cutoff}) order by id limit ${limit + 1}`;
    const items = rows.slice(0, limit).map(row => row.record);
    return rows.length > limit ? { items, next: { tenant, id: items[items.length - 1].id } } : { items };
  }

  override async close(ctx: Context) {
    this.ended = true;
    await super.close(ctx);
  }
}

class Batch<K, V> {
  private query: (keys: K[]) => Promise<{ pos: number; value: V }[]>;
  private pending: { key: K; resolve(value?: V): void; reject(error: unknown): void }[] = [];
  constructor(query: (keys: K[]) => Promise<{ pos: number; value: V }[]>) { this.query = query; }
  read(key: K) {
    return new Promise<V | undefined>((resolve, reject) => {
      if (!this.pending.length) queueMicrotask(() => this.flush());
      this.pending.push({ key, resolve, reject });
    });
  }
  private async flush() {
    const batch = this.pending;
    this.pending = [];
    try {
      const rows = await this.query(batch.map(({ key }, pos) => ({ ...key, pos })));
      const values = new Map(rows.map(row => [row.pos, row.value]));
      batch.forEach((item, i) => item.resolve(values.get(i)));
    } catch (error) {
      for (const item of batch) item.reject(error);
    }
  }
}
