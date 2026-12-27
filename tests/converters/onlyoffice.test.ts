import { expect, test } from "bun:test";

import { getPossibleTargets } from "../../src/converters/main";
import { convert, properties } from "../../src/converters/onlyoffice";
import { runCommonTests } from "./helpers/commonTests";
import { createMockExecFile } from "./helpers/converters";

runCommonTests(convert);

test("calls x2t with the input and target paths", async () => {
  const { execFile, calls } = createMockExecFile();

  await expect(
    convert("in/report.docx", "docx", "pdf", "out/report.pdf", undefined, execFile),
  ).resolves.toBe("Done");

  expect(calls).toEqual([{ cmd: "x2t", args: ["in/report.docx", "out/report.pdf"] }]);
});

test("rejects with stderr when x2t fails", async () => {
  // Node's execFile errors already carry the command and stderr in the message,
  // and the converter passes the original error through untouched.
  const error = new Error(
    'Command failed: x2t in/deck.pptx out/deck.pdf\nDoctRenderer:<result><error code="open" /></result>',
  );
  const { execFile } = createMockExecFile({ error });

  await expect(
    convert("in/deck.pptx", "pptx", "pdf", "out/deck.pdf", undefined, execFile),
  ).rejects.toBe(error);
});

test("does not offer formats x2t cannot write", () => {
  const targets = Object.values(properties.to).flat();

  expect(targets).not.toContain("doc");
  expect(targets).not.toContain("ppt");
});

test("keeps each category's targets within the same kind of document", () => {
  const categories = Object.entries(properties.to);

  for (const [name, targets] of categories) {
    for (const [otherName, otherTargets] of categories) {
      if (name === otherName) continue;
      // PDF is the only format every kind of document can be exported to
      expect(targets.filter((t) => otherTargets.includes(t))).toEqual(["pdf"]);
    }
  }
});

test("is offered for presentations, which no other office converter reads", () => {
  expect(getPossibleTargets("pptx").onlyoffice).toEqual(properties.to.presentation);
  expect(getPossibleTargets("ppt").onlyoffice).toContain("pdf");
});

test("is offered next to LibreOffice for Word and Excel files", () => {
  for (const [ext, targets] of [
    ["docx", properties.to.document],
    ["xlsx", properties.to.spreadsheet],
  ] as const) {
    const converters = getPossibleTargets(ext);
    expect(converters.onlyoffice).toEqual(targets);

    // LibreOffice comes first, so it stays the default converter for these
    const order = Object.keys(converters);
    expect(order.indexOf("libreoffice")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("libreoffice")).toBeLessThan(order.indexOf("onlyoffice"));
  }
});
