import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { getPossibleTargets, mainConverter, parseFileName } from "../../../src/converters/main";
import { createSandboxedExec } from "../../../src/helpers/sandbox";

const testsDirectory = path.resolve("tests/integration/converters");
const inputFileNames = (await readdir(path.join(testsDirectory, "inputs")))
  .filter((fileName) => !fileName.startsWith("."))
  .sort();

// one test per input file x registered converter, skipping converters with no targets for the input
const cases: [inputFileName: string, converterName: string][] = [];
for (const inputFileName of inputFileNames) {
  const { filetype: inputFileType } = parseFileName(inputFileName);
  const possibleTargets = getPossibleTargets(inputFileType);
  for (const converterName of Object.keys(possibleTargets)) {
    if ((possibleTargets[converterName] ?? []).length > 0) {
      cases.push([inputFileName, converterName]);
    }
  }
}

test.each(cases)(
  "converts all targets from %s with %s",
  async (inputFileName, converterName) => {
    const { filetype: inputFileType, stem: inputStem } = parseFileName(inputFileName);
    const inputsDirectory = path.join(testsDirectory, "inputs");
    const inputPath = path.join(inputsDirectory, inputFileName);
    const declaredTargets = [...new Set(getPossibleTargets(inputFileType)[converterName] ?? [])];
    // outputs are kept in a gitignored folder for manual inspection
    const outputsDirectory = path.join(testsDirectory, "outputs", inputFileName, converterName);
    await rm(outputsDirectory, { recursive: true, force: true });
    await mkdir(outputsDirectory, { recursive: true });
    // mirror handleConvert in src/converters/main.ts: each converter runs through
    // createSandboxedExec with its own Landlock ruleset (per-job temp dir included)
    const tempJobDir = await mkdtemp(path.join(tmpdir(), "convertx-test-"));
    const sandboxedExec = createSandboxedExec({
      inputDir: inputsDirectory,
      outputDir: outputsDirectory,
      tempDir: tempJobDir,
    });
    const failures: string[] = [];
    const originalConsoleLog = console.log;
    const originalConsoleError = console.error;
    console.log = () => {};
    console.error = () => {};

    try {
      for (const target of declaredTargets) {
        const actualPath = path.join(outputsDirectory, `${inputStem}.${target}`);

        try {
          // mainConverter resolves with a status string instead of throwing on failure;
          // sandboxedExec is passed through so the converter runs under its Landlock ruleset
          const result = await mainConverter(
            inputPath,
            inputFileType,
            target,
            actualPath,
            {},
            converterName,
            sandboxedExec,
          );
          if (result === "Failed, check logs" || result === "File type not supported") {
            failures.push(target);
            continue;
          }
          const stat = await Bun.file(actualPath).stat();
          if (stat.size === 0) {
            failures.push(target);
          }
        } catch {
          failures.push(target);
        }
      }
    } finally {
      await rm(tempJobDir, { recursive: true, force: true });
      console.log = originalConsoleLog;
      console.error = originalConsoleError;
    }

    expect(failures.sort()).toMatchSnapshot();
  },
  120000,
);
