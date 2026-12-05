import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { createMemoryDb, MIGRATED_COPY } from "./src/db/client";

/**
 * One migrated, empty database for the whole run. Every test file with a database used to run all the migrations
 * itself (106 of them in 78 files: two to five seconds each, and the reason the suite timed out on a busy computer);
 * each now starts from a copy of this one, which takes half a second (`createMemoryDb`). The migrations still run
 * from nothing once a run, here, so one that is broken stops the run before any test.
 */
export default async function setup(): Promise<() => void> {
  const folder = mkdtempSync(path.join(os.tmpdir(), "studio-tests-"));
  const file = path.join(folder, "migrated.tar");
  delete process.env[MIGRATED_COPY];
  const { db, close } = await createMemoryDb();
  // Drizzle's PGlite database carries its client, which can write a copy of itself (as scripts/e2e-database.ts does).
  const client = (db as unknown as { $client: PGlite }).$client;
  writeFileSync(file, Buffer.from(await (await client.dumpDataDir("none")).arrayBuffer()));
  await close();
  // The test files' processes start after this, and read where the copy is from their environment.
  process.env[MIGRATED_COPY] = file;
  return () => rmSync(folder, { recursive: true, force: true });
}
