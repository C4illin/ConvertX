import { rmSync } from "node:fs";

import { staticPlugin } from "@elysia/static";
import { Elysia, NotFound } from "elysia";
import { autoHead } from "elysia/auto-head";

import db from "./db/db";
import { Jobs } from "./db/types";
import { createEdenClient, type EdenAppClient } from "./eden";
import { AUTO_DELETE_EVERY_N_HOURS, WEBROOT } from "./helpers/env";
import { html } from "./helpers/htmlPlugin";
import { outputDir, uploadsDir } from "./helpers/paths";
import "./helpers/printVersions";
import { scheduleDelayed, ScheduledTask } from "./helpers/scheduleDelayed";
import { chooseConverter } from "./pages/chooseConverter";
import { convert } from "./pages/convert";
import { deleteFile } from "./pages/deleteFile";
import { deleteJob } from "./pages/deleteJob";
import { download } from "./pages/download";
import { healthcheck } from "./pages/healthcheck";
import { history } from "./pages/history";
import { listConverters } from "./pages/listConverters";
import { results } from "./pages/results";
import { root } from "./pages/root";
import { upload } from "./pages/upload";
import { user } from "./pages/user";

// Re-export the composed app type so consumers can use @elysia/eden for type-safe clients.
export type { App } from "./eden";

const app = new Elysia({
  serve: {
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
  },
  prefix: WEBROOT,
})
  .use(html())
  .use(
    await staticPlugin({
      assets: "public",
      prefix: "",
    }),
  )
  .use(user)
  .use(root)
  .use(upload)
  .use(history)
  .use(convert)
  .use(download)
  .use(deleteJob)
  .use(results)
  .use(deleteFile)
  .use(listConverters)
  .use(chooseConverter)
  .use(healthcheck)
  .onError(({ error, request }) => {
    if (error instanceof NotFound) {
      console.warn(`404: ${request.method} ${new URL(request.url).pathname}`);
      return;
    }
    console.error(error);
  });

if (process.env.NODE_ENV !== "production") {
  await import("./helpers/tailwind").then(async ({ generateTailwind }) => {
    const result = await generateTailwind();

    app.get("/generated.css", {}, ({ set }) => {
      set.headers["content-type"] = "text/css";
      return result;
    });
  });
}

// Elysia 2 moved automatic HEAD handling out of the core into this opt-in
// plugin; without it HEAD requests 404 instead of answering like GET.
await autoHead()(app);

app.listen(process.env.PORT || 3000);

/**
 * Construct the server URL with explicit fallbacks for hostname and port. app.server?.hostname and
 * app.server?.port may be undefined (Elysia's Server type is a union that doesn't expose these
 * directly), so we fall back to "localhost" and the configured/default port respectively.
 */
const serverUrl = () => {
  const s = app.server;
  const host = s?.hostname ?? "localhost";
  const port = s?.port ?? (process.env.PORT || 3000);
  return `http://${host}:${port}${WEBROOT}`;
};

console.log(`🦊 Elysia is running at ${serverUrl()}`);

// Create an Eden client for type-safe server-side API access and testing.
export const eden: EdenAppClient = createEdenClient(serverUrl());

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
const autoDeleteIntervalMs = AUTO_DELETE_EVERY_N_HOURS * MILLISECONDS_PER_HOUR;
let clearJobsTimer: ScheduledTask;

const clearJobs = () => {
  const jobs = db
    .query("SELECT * FROM jobs WHERE date_created < ?")
    .as(Jobs)
    .all(new Date(Date.now() - autoDeleteIntervalMs).toISOString());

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

  clearJobsTimer = scheduleDelayed(autoDeleteIntervalMs, clearJobs);
};

if (AUTO_DELETE_EVERY_N_HOURS > 0) {
  clearJobs();
}

let isShuttingDown = false;
const handleShutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (clearJobsTimer) {
    clearJobsTimer.cancel();
  }
  try {
    await app.stop(true);
    db.close();
    process.exit(0);
  } catch (error) {
    console.error("Error during graceful shutdown:", error);
    process.exit(1);
  }
};

process.on("SIGINT", () => void handleShutdown());
process.on("SIGTERM", () => void handleShutdown());
