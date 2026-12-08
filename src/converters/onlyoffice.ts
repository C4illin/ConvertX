import { execFile as execFileOriginal } from "node:child_process";

import type { ExecFileFn } from "./types";

// x2t is the conversion core of ONLYOFFICE. It ships inside the DocumentBuilder
// release, which the Dockerfile unpacks to /opt/onlyoffice/documentbuilder.
// We call x2t directly instead of docbuilder: the free docbuilder stamps an
// "Unregistered Version" watermark on everything it saves, x2t does not.
// x2t finds its fonts through the font cache the Dockerfile builds.

export const properties = {
  from: {
    document: [
      "doc",
      "docm",
      "docx",
      "dot",
      "dotm",
      "dotx",
      "fb2",
      "fodt",
      "html",
      "odt",
      "ott",
      "rtf",
    ],
    spreadsheet: ["fods", "ods", "ots", "xls", "xlsm", "xlsx", "xlt", "xltm", "xltx"],
    presentation: [
      "fodp",
      "odp",
      "otp",
      "pot",
      "potm",
      "potx",
      "pps",
      "ppsm",
      "ppsx",
      "ppt",
      "pptm",
      "pptx",
    ],
  },
  to: {
    // x2t can read .doc and .ppt but cannot write them
    document: [
      "docm",
      "docx",
      "dotm",
      "dotx",
      "epub",
      "fb2",
      "html",
      "odt",
      "ott",
      "pdf",
      "rtf",
      "txt",
    ],
    spreadsheet: ["csv", "ods", "ots", "pdf", "xls", "xlsm", "xlsx", "xltm", "xltx"],
    presentation: ["odp", "otp", "pdf", "potm", "potx", "ppsm", "ppsx", "pptm", "pptx"],
  },
};

export function convert(
  filePath: string,
  _fileType: string,
  _convertTo: string,
  targetPath: string,
  _options?: unknown,
  execFile: ExecFileFn = execFileOriginal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    // x2t picks the output format from the target extension. Don't pass it a
    // fonts directory: with one, spreadsheet and slide PDF export crashes at
    // random, while the prebuilt font cache works every time.
    execFile("x2t", [filePath, targetPath], (error, stdout, stderr) => {
      if (error) {
        reject(`error: ${error}${stderr ? `\nstderr: ${stderr}` : ""}`);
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
