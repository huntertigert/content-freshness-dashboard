// Bundles the API into api/[...route].js as one CommonJS file with no imports left,
// so Vercel can run it without compiling anything. Re-run after changing the API:
//   node vercel-api/build.mjs
import { build } from "../artifacts/api-server/node_modules/esbuild/lib/main.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  absWorkingDir: root,
  entryPoints: ["vercel-api/handler.ts"],
  outfile: "api/[...route].js",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  logLevel: "info",
});
