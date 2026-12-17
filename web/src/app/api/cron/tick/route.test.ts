import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// The jobs themselves are tested in src/server/tasks.test.ts: here only who may start them (the test audit of
// 2026-11-30: no route handler had a test).
const run = vi.fn(async () => ({ failedJobs: [] as string[] }));
const record = vi.fn(async () => undefined);
vi.mock("@/db/client", () => ({ getDb: async () => ({}) }));
vi.mock("@/server/runtime", () => ({ taskDeps: async () => ({ now: new Date("2026-11-30T15:00:00Z") }) }));
vi.mock("@/server/tasks", () => ({ runScheduledTasks: (...args: unknown[]) => run(...(args as [])) }));
vi.mock("@/server/heartbeat", () => ({ recordSchedulerRun: (...args: unknown[]) => record(...(args as [])) }));

const { GET } = await import("./route");
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/tick", { headers: authorization ? { authorization } : {} }) as unknown as NextRequest);

describe("GET /api/cron/tick", () => {
  beforeEach(() => {
    run.mockClear();
    record.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("runs the jobs for the scheduler that gives the secret", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    const answer = await call("Bearer s3cret-value");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(run).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("answers 500 and records no healthy run when a job failed, the others having run", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    run.mockResolvedValueOnce({ failedJobs: ["deliver emails"] });
    const answer = await call("Bearer s3cret-value");
    expect(answer.status).toBe(500);
    expect(await answer.json()).toMatchObject({ ok: false, failedJobs: ["deliver emails"] });
    expect(record).not.toHaveBeenCalled();
  });

  it("refuses a missing or wrong secret, one of the same length too, and runs nothing", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    for (const given of [undefined, "Bearer wrong", "Bearer s3cret-valuX", "s3cret-value"]) {
      expect((await call(given)).status, String(given)).toBe(401);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses to run open in production when no secret is set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    expect((await call()).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
});
