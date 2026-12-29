import { scanFolder, fetchFile } from "../../src/sdk.mjs";
export default {
  scan: ({ source, config }) => scanFolder(source, config),
  fetch: fetchFile,
};
