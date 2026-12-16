import { access, copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "docs");
const assets = [
  "index.html",
  "styles.css",
  "app.js",
  "api-client.mjs",
  "export-assets.mjs",
];
const modules = ["engine.mjs", "retrieval.mjs", "seed.mjs", "visuals.mjs"];
for (const file of assets) await access(path.join(root, "public", file));
for (const file of modules) await access(path.join(root, "shared", file));
await mkdir(path.join(destination, "shared"), { recursive: true });
for (const file of assets)
  await copyFile(path.join(root, "public", file), path.join(destination, file));
for (const file of modules)
  await copyFile(
    path.join(root, "shared", file),
    path.join(destination, "shared", file),
  );
await writeFile(
  path.join(destination, "runtime-config.js"),
  "export const STATIC_DEMO = true;\n",
);
await writeFile(path.join(destination, ".nojekyll"), "");
console.log(
  "Static fictional workspace built in docs/. The same engine is used; no model, secrets or social sending adapter is bundled.",
);
