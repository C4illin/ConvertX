import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { convert } from "../../src/converters/pandoc";
import { runCommonTests } from "./helpers/commonTests";
import { captureConsole, createMockExecFile } from "./helpers/converters";

runCommonTests(convert);

describe("convert", () => {
  test("should call pandoc with correct arguments (normal)", async () => {
    const { execFile, calls } = createMockExecFile();

    const result = await convert(
      "input.md",
      "markdown",
      "html",
      "output.html",
      undefined,
      execFile,
    );

    expect(calls).toEqual([
      {
        cmd: "pandoc",
        args: ["input.md", "-f", "markdown", "-t", "html", "-o", "output.html"],
      },
    ]);
    expect(result).toBe("Done");
  });

  test.each(["pdf", "latex"])("should use the xelatex pdf engine for %s", async (convertTo) => {
    const { execFile, calls } = createMockExecFile();

    await convert("input.md", "markdown", convertTo, `output.${convertTo}`, undefined, execFile);

    expect(calls[0]?.args).toEqual([
      "--pdf-engine=xelatex",
      "input.md",
      "-f",
      "markdown",
      "-t",
      convertTo,
      "-o",
      `output.${convertTo}`,
    ]);
  });

  test("should not set a pdf engine for other targets", async () => {
    const { execFile, calls } = createMockExecFile();

    await convert("input.md", "markdown", "docx", "output.docx", undefined, execFile);

    expect(calls[0]?.args.some((arg) => arg.startsWith("--pdf-engine"))).toBe(false);
  });

  test("should not fail when pandoc prints more than 1 MB of warnings (#538)", async () => {
    // a stand-in for pandoc, because a mocked execFile does not enforce maxBuffer
    const binDir = mkdtempSync(join(tmpdir(), "convertx-pandoc-"));
    const fakePandoc = join(binDir, "pandoc");
    writeFileSync(fakePandoc, "#!/bin/sh\nhead -c 2097152 /dev/zero | tr '\\0' w >&2\n");
    chmodSync(fakePandoc, 0o755);

    const originalPath = process.env.PATH;
    process.env.PATH = `${binDir}${delimiter}${originalPath}`;
    const output = captureConsole();

    try {
      const result = await convert("input.md", "markdown", "pdf", "output.pdf");

      expect(result).toBe("Done");
      expect(output.errors[0]).toHaveLength("stderr: ".length + 2097152);
    } finally {
      output.restore();
      process.env.PATH = originalPath;
      rmSync(binDir, { recursive: true });
    }
  });
});
