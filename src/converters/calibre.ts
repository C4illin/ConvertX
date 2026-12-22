import { execFile as execFileOriginal } from "node:child_process";

import { ExecFileFn } from "./types";

export const properties = {
  from: {
    document: [
      "azw3",
      "azw4",
      "chm",
      "cbr",
      "cbz",
      "cbt",
      "cba",
      "cb7",
      "djvu",
      "docx",
      "epub",
      "fb2",
      "htlz",
      "html",
      "lit",
      "lrf",
      "mobi",
      "odt",
      "pdb",
      "pdf",
      "pml",
      "rb",
      "rtf",
      "snb",
      "tcr",
      "txt",
    ],
  },
  to: {
    document: [
      "azw3",
      "docx",
      "epub",
      "fb2",
      "html",
      "htmlz",
      "kepub.epub",
      "lit",
      "lrf",
      "mobi",
      "oeb",
      "pdb",
      "pdf",
      "pml",
      "rb",
      "rtf",
      "snb",
      "tcr",
      "txt",
      "txtz",
    ],
  },
};

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  execFile: ExecFileFn = execFileOriginal, // to make it mockable
): Promise<string> {
  const normalizedFileType = fileType.toLowerCase();
  const fileExt = (filePath.split(".").pop() ?? "").toLowerCase();

  if (
    normalizedFileType === "recipe" ||
    normalizedFileType === "downloaded_recipe" ||
    fileExt === "recipe" ||
    fileExt === "downloaded_recipe"
  ) {
    throw new Error("Recipe files are not supported");
  }

  return new Promise((resolve, reject) => {
    execFile("ebook-convert", [filePath, targetPath], (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }

      if (stdout) {
        console.log(`stdout: ${stdout}`);
      }

      if (stderr) {
        console.error(`stderr: ${stderr}`);
      }

      resolve("Done");
    });
  });
}
