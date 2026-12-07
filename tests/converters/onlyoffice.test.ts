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
  const { execFile } = createMockExecFile({
    error: new Error("Command failed: x2t"),
    stderr: 'DoctRenderer:<result><error code="open" /></result>',
  });

  await expect(
    convert("in/deck.pptx", "pptx", "pdf", "out/deck.pdf", undefined, execFile),
  ).rejects.toBe(
    'error: Error: Command failed: x2t\nstderr: DoctRenderer:<result><error code="open" /></result>',
  );
});

test("does not offer formats x2t cannot write", () => {
  const targets = Object.values(properties.to).flat();

  expect(targets).not.toContain("doc");
  expect(targets).not.toContain("ppt");
});

test("keeps each category's targets within the same kind of document", () => {
  expect(properties.to.document).not.toContain("xlsx");
  expect(properties.to.spreadsheet).not.toContain("docx");
  expect(properties.to.presentation).not.toContain("xlsx");
});

test("is offered for presentations, which no other office converter reads", () => {
  expect(getPossibleTargets("pptx").onlyoffice).toEqual(properties.to.presentation);
  expect(getPossibleTargets("ppt").onlyoffice).toContain("pdf");
});

test("is offered next to LibreOffice for Word and Excel files", () => {
  const docx = getPossibleTargets("docx");
  expect(Object.keys(docx)).toContain("libreoffice");
  expect(docx.onlyoffice).toEqual(properties.to.document);

  expect(getPossibleTargets("xlsx").onlyoffice).toEqual(properties.to.spreadsheet);
});
