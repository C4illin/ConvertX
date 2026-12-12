/** Removes old conversion jobs together with the files they produced. */

import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";

import { Jobs } from "../db/types";
import { scheduleDelayed } from "./scheduleDelayed";

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

/** Schedules a task with a cron expression and returns a handle that stops it. */
export type CronScheduler = (expression: string, task: () => void) => { stop: () => void };

/** Schedules a task once every delayMs and returns a handle that cancels it. */
export type IntervalScheduler = (delayMs: number, task: () => void) => { cancel: () => void };

const scheduleWithCron: CronScheduler = (expression, task) => Bun.cron(expression, task);

const scheduleWithInterval: IntervalScheduler = (delayMs, task) => scheduleDelayed(delayMs, task);

export type AutoDeleteOptions = {
  db: Database;
  uploadsDir: string;
  outputDir: string;
  /** Jobs created longer ago than this many hours are deleted. */
  retentionHours: number;
  /** Cron expression that replaces the fixed interval when set. */
  cron?: string | undefined;
  now?: () => number;
  cronScheduler?: CronScheduler;
  intervalScheduler?: IntervalScheduler;
};

export type AutoDeleteHandle = { stop: () => void };

/**
 * Deletes every job older than the retention window and the upload/output directories of each
 * deleted job. Returns the number of deleted jobs.
 */
export function deleteExpiredJobs({
  db,
  uploadsDir,
  outputDir,
  retentionHours,
  now = Date.now,
}: Omit<AutoDeleteOptions, "cron">): number {
  const jobs = db
    .query("SELECT * FROM jobs WHERE date_created < ?")
    .as(Jobs)
    .all(new Date(now() - retentionHours * MILLISECONDS_PER_HOUR).toISOString());

  for (const job of jobs) {
    // delete the directories
    rmSync(`${outputDir}${job.user_id}/${job.id}`, {
      recursive: true,
      force: true,
    });
    rmSync(`${uploadsDir}${job.user_id}/${job.id}`, {
      recursive: true,
      force: true,
    });

    // delete the job
    db.query("DELETE FROM jobs WHERE id = ?").run(job.id);
  }

  return jobs.length;
}

/**
 * Starts the periodic cleanup, running once immediately so the first pass does not wait for the
 * schedule. Returns undefined when the retention window is disabled.
 *
 * With a cron expression the cleanup runs on that schedule, otherwise on a fixed interval of
 * retentionHours, which is also the age after which a job is deleted. A sparse cron only moves when
 * the checks happen, so expired jobs can survive until the next scheduled run.
 *
 * An unusable cron expression is reported and the fixed interval is used instead, because a typo in
 * an optional setting must not stop the server from starting.
 */
export function startAutoDelete(options: AutoDeleteOptions): AutoDeleteHandle | undefined {
  const { retentionHours, cron } = options;
  if (!Number.isFinite(retentionHours) || retentionHours <= 0) {
    if (cron) {
      console.warn(
        `AUTO_DELETE_CRON is set but AUTO_DELETE_EVERY_N_HOURS is ${retentionHours}, so the cleanup stays disabled.`,
      );
    }
    return undefined;
  }

  let stopped = false;

  const run = () => {
    if (stopped) {
      return;
    }
    deleteExpiredJobs(options);
  };

  if (cron) {
    let job: { stop: () => void } | undefined;
    try {
      job = (options.cronScheduler ?? scheduleWithCron)(cron, run);
    } catch (error) {
      console.warn(
        `AUTO_DELETE_CRON "${cron}" is not a valid cron expression, checking every ${retentionHours} hours instead:`,
        error,
      );
    }

    if (job) {
      run();
      return {
        stop: () => {
          stopped = true;
          job.stop();
        },
      };
    }
  }

  // The interval scheduler fires once per arm, so each run arms the next one.
  let timer: { cancel: () => void } | undefined;
  const intervalMs = retentionHours * MILLISECONDS_PER_HOUR;
  const scheduleNext = () => {
    timer = (options.intervalScheduler ?? scheduleWithInterval)(intervalMs, () => {
      if (stopped) {
        return;
      }
      deleteExpiredJobs(options);
      scheduleNext();
    });
  };
  scheduleNext();
  run();

  return {
    stop: () => {
      stopped = true;
      timer?.cancel();
    },
  };
}
