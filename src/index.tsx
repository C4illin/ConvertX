import { html } from "@elysiajs/html";
import { staticPlugin } from "@elysiajs/static";
import { Elysia } from "elysia";

import db from "./db/db";
import { createEdenClient, type EdenAppClient } from "./eden";
import { type AutoDeleteHandle, startAutoDelete } from "./helpers/autoDelete";
import { AUTO_DELETE_CRON, AUTO_DELETE_EVERY_N_HOURS, WEBROOT } from "./helpers/env";
import "./helpers/printVersions";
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

export const uploadsDir = "./data/uploads/";
export const outputDir = "./data/output/";

// Re-export the composed app type so consumers can use @elysiajs/eden for type-safe clients.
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
  .onError(({ error, code, request }) => {
    if (code === "NOT_FOUND") {
      console.warn(`404: ${request.method} ${new URL(request.url).pathname}`);
      return;
    }
    console.error(error);
  });

if (process.env.NODE_ENV !== "production") {
  await import("./helpers/tailwind").then(async ({ generateTailwind }) => {
    const result = await generateTailwind();

    app.get("/generated.css", ({ set }) => {
      set.headers["content-type"] = "text/css";
      return result;
    });
  });
}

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
export const eden = createEdenClient(serverUrl()) as EdenAppClient;

const autoDeleteTimer: AutoDeleteHandle | undefined = startAutoDelete({
  db,
  uploadsDir,
  outputDir,
  retentionHours: AUTO_DELETE_EVERY_N_HOURS,
  cron: AUTO_DELETE_CRON,
});

let isShuttingDown = false;
const handleShutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (autoDeleteTimer) {
    autoDeleteTimer.stop();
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

process.on("SIGINT", handleShutdown);
process.on("SIGTERM", handleShutdown);
