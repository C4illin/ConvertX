import { afterEach, describe, expect, test } from "bun:test";

import { type ClientEnv, setupClient } from "./dom";

let env: ClientEnv;
afterEach(() => env.teardown());

const page = (value: number, max: number) => `
  <main>
    <button data-action="download-all">All</button>
    <progress max="${max}" value="${value}"></progress>
    <table><tbody>
      <tr><td><a download="a.csv" href="/download/1/a.csv">a</a></td></tr>
      <tr><td><a download="b.csv" href="/download/1/b.csv">b</a></td></tr>
    </tbody></table>
  </main>`;

describe("results.ts", () => {
  test("does not poll when every file is converted", async () => {
    env = setupClient(page(2, 2), "http://localhost/results/7");
    await env.load("results.ts");
    await Bun.sleep(10);

    expect(env.fetchCalls).toEqual([]);
    expect(env.timers).toEqual([]);
  });

  test("polls /progress/:jobId and replaces the content while converting", async () => {
    env = setupClient(page(1, 2), "http://localhost/results/7");
    env.respondWith("<p id='fresh'>updated</p><progress max='2' value='1'></progress>");
    await env.load("results.ts");
    await Bun.sleep(10);

    expect(env.fetchCalls).toHaveLength(1);
    expect(env.fetchCalls[0]).toMatchObject({ method: "POST" });
    expect(env.fetchCalls[0]!.url).toEndWith("/progress/7");
    expect(env.timers[0]?.ms).toBe(1000);
    expect(document.getElementById("fresh")?.textContent).toBe("updated");
  });

  test("waits for the in-flight request before scheduling another poll", async () => {
    env = setupClient(page(0, 2), "http://localhost/results/7");
    env.respondWith("<progress max='2' value='1'></progress>");
    const pending = Promise.withResolvers<void>();
    const fetchNow = globalThis.fetch;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const response = await fetchNow(...args);
      await pending.promise;
      return response;
    }) as typeof fetch;

    await env.load("results.ts");
    const scheduledWhilePending = env.timers.length;
    pending.resolve();
    await Bun.sleep(10);

    expect(env.fetchCalls).toHaveLength(1);
    expect(scheduledWhilePending).toBe(0);
    expect(env.timers.map((timer) => timer.ms)).toEqual([1000]);
  });

  test("stops polling as soon as the response shows a completed job", async () => {
    env = setupClient(page(1, 2), "http://localhost/results/7");
    env.respondWith("<progress max='2' value='2'></progress>");
    await env.load("results.ts");
    await Bun.sleep(10);

    expect(env.fetchCalls).toHaveLength(1);
    expect(env.timers).toEqual([]);
  });

  test("keeps the page untouched when the progress request fails", async () => {
    env = setupClient(page(1, 2), "http://localhost/results/7");
    env.respondWith({ message: "Job not found." }, 404);
    await env.load("results.ts");
    await Bun.sleep(10);

    expect(document.querySelector("progress")).not.toBeNull();
    expect(document.getElementById("fresh")).toBeNull();
    expect(env.timers.map((timer) => timer.ms)).toEqual([1000]);
    expect(env.console.logs.join("\n")).toContain("POST /progress failed: 404");
  });

  test("download-all clicks every download link, staggered by 300ms", async () => {
    env = setupClient(page(2, 2), "http://localhost/results/7");
    await env.load("results.ts");

    const clicked: string[] = [];
    for (const link of document.querySelectorAll("a[download]")) {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        clicked.push(link.getAttribute("download")!);
      });
    }

    document.querySelector<HTMLElement>("[data-action='download-all']")!.click();

    expect(env.timers.map((t) => t.ms)).toEqual([0, 300]);
    env.timers.forEach((t) => t.fn());
    expect(clicked).toEqual(["a.csv", "b.csv"]);
  });
});
