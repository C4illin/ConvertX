import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type AutoDeleteOptions,
  type CronScheduler,
  deleteExpiredJobs,
  type IntervalScheduler,
  startAutoDelete,
} from "../../src/helpers/autoDelete";

const testRoot = process.env.CONVERTX_TEST_ROOT;
if (!testRoot) {
  // Without tests/preload.ts the helper would default to ./data next to real conversions.
  throw new Error("Auto-delete tests must run via `bun test` so that tests/preload.ts is loaded.");
}

const ONE_HOUR_MS = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

let db: Database;
let dbPath: string;
let uploadsDir: string;
let outputDir: string;

function insertJob(id: number, ageMs: number, userId = 1): void {
  db.query("INSERT INTO jobs (id, user_id, date_created) VALUES (?, ?, ?)").run(
    id,
    userId,
    new Date(NOW - ageMs).toISOString(),
  );
}

function writeJobFiles(id: number, userId = 1): void {
  mkdirSync(join(uploadsDir, String(userId), String(id)), { recursive: true });
  mkdirSync(join(outputDir, String(userId), String(id)), { recursive: true });
  writeFileSync(join(uploadsDir, String(userId), String(id), "input.txt"), "upload");
  writeFileSync(join(outputDir, String(userId), String(id), "output.txt"), "output");
}

function baseOptions(): Omit<AutoDeleteOptions, "cron" | "cronScheduler" | "intervalScheduler"> {
  return {
    db,
    uploadsDir: `${uploadsDir}/`,
    outputDir: `${outputDir}/`,
    retentionHours: 24,
    now: () => NOW,
  };
}

beforeEach(() => {
  dbPath = join(
    testRoot,
    `auto-delete-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`,
  );
  uploadsDir = join(testRoot, `uploads-${Math.random().toString(16).slice(2)}`);
  outputDir = join(testRoot, `output-${Math.random().toString(16).slice(2)}`);
  db = new Database(dbPath, { create: true });
  db.exec(`
    CREATE TABLE jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date_created TEXT NOT NULL
    );
  `);
});

afterEach(() => {
  db.close();
  if (existsSync(dbPath)) {
    rmSync(dbPath, { force: true });
  }
  rmSync(uploadsDir, { recursive: true, force: true });
  rmSync(outputDir, { recursive: true, force: true });
});

describe("deleteExpiredJobs", () => {
  test("keeps jobs inside the retention window and deletes older ones", () => {
    insertJob(1, ONE_HOUR_MS);
    insertJob(2, 25 * ONE_HOUR_MS);
    writeJobFiles(1);
    writeJobFiles(2);

    const deleted = deleteExpiredJobs(baseOptions());

    expect(deleted).toBe(1);
    const remaining = db.query("SELECT id FROM jobs").all() as { id: number }[];
    expect(remaining.map((row) => row.id)).toEqual([1]);

    expect(existsSync(join(uploadsDir, "1", "1"))).toBe(true);
    expect(existsSync(join(outputDir, "1", "1"))).toBe(true);
    expect(existsSync(join(uploadsDir, "1", "2"))).toBe(false);
    expect(existsSync(join(outputDir, "1", "2"))).toBe(false);
  });

  test("deletes nothing when every job is newer than the retention window", () => {
    insertJob(1, 2 * ONE_HOUR_MS);

    expect(deleteExpiredJobs(baseOptions())).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 1 });
  });

  test("removes the files of a job whose directories are missing", () => {
    insertJob(1, 25 * ONE_HOUR_MS);

    expect(() => deleteExpiredJobs(baseOptions())).not.toThrow();
    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
  });

  test("treats the retention window as the age after which a job is deleted", () => {
    // exactly on the boundary the comparison is strict, so the job survives
    insertJob(1, 24 * ONE_HOUR_MS);
    insertJob(2, 24 * ONE_HOUR_MS + 1);

    expect(deleteExpiredJobs(baseOptions())).toBe(1);
    expect(db.query("SELECT id FROM jobs").all()).toEqual([{ id: 1 }]);
  });
});

type ScheduledCall = { kind: "cron"; expression: string } | { kind: "interval"; delayMs: number };

function captureSchedulers(): {
  calls: ScheduledCall[];
  /** Number of tasks registered so far, including the ones re-armed after each run. */
  armed: () => number;
  fire: () => void;
  stop: () => number;
  cronScheduler: CronScheduler;
  intervalScheduler: IntervalScheduler;
} {
  const calls: ScheduledCall[] = [];
  const tasks: (() => void)[] = [];
  let stops = 0;

  const cronScheduler: CronScheduler = (expression, scheduledTask) => {
    calls.push({ kind: "cron", expression });
    tasks.push(scheduledTask);
    return { stop: () => (stops += 1) };
  };
  const intervalScheduler: IntervalScheduler = (delayMs, scheduledTask) => {
    calls.push({ kind: "interval", delayMs });
    tasks.push(scheduledTask);
    return { cancel: () => (stops += 1) };
  };

  return {
    calls,
    armed: () => tasks.length,
    // the last registered task is the one the scheduler is currently waiting on
    fire: () => tasks.at(-1)?.(),
    stop: () => stops,
    cronScheduler,
    intervalScheduler,
  };
}

describe("startAutoDelete", () => {
  test("schedules the cleanup on the cron expression when one is configured", () => {
    const scheduler = captureSchedulers();
    const handle = startAutoDelete({
      ...baseOptions(),
      retentionHours: 24,
      cron: "0 */6 * * *",
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    expect(scheduler.calls).toEqual([{ kind: "cron", expression: "0 */6 * * *" }]);
    expect(handle).toBeDefined();

    handle?.stop();
    expect(scheduler.stop()).toBe(1);
  });

  test("falls back to the hourly interval when no cron expression is set", () => {
    const scheduler = captureSchedulers();
    startAutoDelete({
      ...baseOptions(),
      retentionHours: 24,
      cron: undefined,
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    expect(scheduler.calls).toEqual([{ kind: "interval", delayMs: 24 * ONE_HOUR_MS }]);
  });

  test("arms the next interval run after each cleanup", () => {
    const scheduler = captureSchedulers();
    const handle = startAutoDelete({
      ...baseOptions(),
      retentionHours: 24,
      cron: undefined,
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    // one task is waiting after start, and each run arms exactly one more
    expect(scheduler.armed()).toBe(1);
    insertJob(1, 25 * ONE_HOUR_MS);
    scheduler.fire();
    expect(scheduler.armed()).toBe(2);
    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });

    insertJob(2, 25 * ONE_HOUR_MS);
    scheduler.fire();
    expect(scheduler.armed()).toBe(3);
    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });

    handle?.stop();
    insertJob(3, 25 * ONE_HOUR_MS);
    scheduler.fire();
    expect(scheduler.armed()).toBe(3);
    expect(db.query("SELECT id FROM jobs").all()).toEqual([{ id: 3 }]);
  });

  test("runs one cleanup immediately so the first pass does not wait for the schedule", () => {
    const scheduler = captureSchedulers();
    insertJob(1, 25 * ONE_HOUR_MS);

    startAutoDelete({
      ...baseOptions(),
      cron: "0 */6 * * *",
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
  });

  test("repeats the cleanup each time the schedule fires", () => {
    const scheduler = captureSchedulers();
    startAutoDelete({
      ...baseOptions(),
      cron: "0 */6 * * *",
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    insertJob(1, ONE_HOUR_MS);
    insertJob(2, 25 * ONE_HOUR_MS);
    scheduler.fire();

    expect(db.query("SELECT id FROM jobs").all()).toEqual([{ id: 1 }]);
  });

  test("does not schedule anything when the retention window is disabled", () => {
    const scheduler = captureSchedulers();

    expect(
      startAutoDelete({
        ...baseOptions(),
        retentionHours: 0,
        cron: "0 */6 * * *",
        cronScheduler: scheduler.cronScheduler,
        intervalScheduler: scheduler.intervalScheduler,
      }),
    ).toBeUndefined();
    expect(scheduler.calls).toEqual([]);
  });

  test("keeps the retention window independent from the cron schedule", () => {
    const scheduler = captureSchedulers();
    // an hourly cron still uses 24 hours as the age after which a job is deleted
    startAutoDelete({
      ...baseOptions(),
      retentionHours: 24,
      cron: "@hourly",
      cronScheduler: scheduler.cronScheduler,
      intervalScheduler: scheduler.intervalScheduler,
    });

    insertJob(1, 2 * ONE_HOUR_MS);
    insertJob(2, 30 * ONE_HOUR_MS);
    scheduler.fire();

    expect(db.query("SELECT id FROM jobs").all()).toEqual([{ id: 1 }]);
  });

  test("registers a real Bun.cron job for a valid expression and stops it again", () => {
    insertJob(1, 25 * ONE_HOUR_MS);
    const handle = startAutoDelete({
      ...baseOptions(),
      cron: "0 */6 * * *",
      intervalScheduler: captureSchedulers().intervalScheduler,
    });

    try {
      expect(handle).toBeDefined();
      expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
    } finally {
      // a failed assertion must not leave the real job scheduled for later test files
      handle?.stop();
    }
  });

  test("falls back to the interval when the real Bun.cron rejects the expression", () => {
    const scheduler = captureSchedulers();
    insertJob(1, 25 * ONE_HOUR_MS);

    const handle = startAutoDelete({
      ...baseOptions(),
      cron: "every six hours",
      // no cronScheduler override: Bun.cron itself throws on the unusable expression
      intervalScheduler: scheduler.intervalScheduler,
    });

    expect(handle).toBeDefined();
    expect(scheduler.calls).toEqual([{ kind: "interval", delayMs: 24 * ONE_HOUR_MS }]);
    // the cleanup still runs, using the retention window from the interval setting
    expect(db.query("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
  });
});
