import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { readLiveScope, defaultStoreFile } from "../../lib/store.mjs";
export async function scoped(requestId: string, tool: string) {
  const scope = await readLiveScope(requestId);
  const directory = path.join(path.dirname(defaultStoreFile()), "audit");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${requestId}.json`);
  let audit: { tool: string; at: string }[] = [];
  try {
    audit = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (audit.length >= 18)
    throw new Error("Tool-call budget exceeded for this scope.");
  audit.push({ tool, at: new Date().toISOString() });
  await writeFile(file, JSON.stringify(audit), { mode: 0o600 });
  return scope;
}
