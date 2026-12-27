import {
  type ChildProcess,
  execFile as execFileOriginal,
  type ExecFileOptions,
} from "node:child_process";

export type ExecFileCallback = (err: Error | null, stdout: string, stderr: string) => void;

export type ExecFileFn = (
  cmd: string,
  args: string[],
  callback: ExecFileCallback,
  options?: ExecFileOptions,
) => ChildProcess | void;

export const defaultExecFile: ExecFileFn = execFileOriginal;

export type ConvertFnWithExecFile = (
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options: unknown,
  execFileOverride?: ExecFileFn,
) => Promise<string>;
