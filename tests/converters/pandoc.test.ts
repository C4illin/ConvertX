import { describe, expect, test } from "bun:test";

import { convert } from "../../src/converters/pandoc";
import { runCommonTests } from "./helpers/commonTests";
import { createMockExecFile } from "./helpers/converters";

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

  test.each([
    ["markdown", "pdf", "markdown+tex_math_single_backslash"],
    ["markdown", "latex", "markdown"],
    ["docx", "pdf", "docx"],
  ])(
    "should use the xelatex pdf engine and the expected reader for %s to %s",
    async (fileType, convertTo, reader) => {
      const { execFile, calls } = createMockExecFile();
      const input = `input.${fileType}`;
      const output = `output.${convertTo}`;

      await convert(input, fileType, convertTo, output, undefined, execFile);

      expect(calls[0]?.args).toEqual([
        "--pdf-engine=xelatex",
        input,
        "-f",
        reader,
        "-t",
        convertTo,
        "-o",
        output,
      ]);
    },
  );

  test("should not set a pdf engine for other targets", async () => {
    const { execFile, calls } = createMockExecFile();

    await convert("input.md", "markdown", "docx", "output.docx", undefined, execFile);

    expect(calls[0]?.args.some((arg) => arg.startsWith("--pdf-engine"))).toBe(false);
  });
});
