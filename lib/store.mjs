import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createInitialState } from "../shared/engine.mjs";
export const defaultStoreFile = () =>
  path.resolve(
    process.env.STUDIO_DATA_FILE ||
      path.join(process.cwd(), ".data", "workspace.json"),
  );
export async function createStore({
  file = defaultStoreFile(),
  initialState,
} = {}) {
  let state;
  try {
    state = JSON.parse(await readFile(file, "utf8"));
    if (
      state.version !== 1 ||
      !Array.isArray(state.brands) ||
      !Array.isArray(state.documents) ||
      !Array.isArray(state.campaigns)
    )
      throw new Error("Unsupported workspace format.");
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error(
        `Workspace cannot be read; preserve the file and check its format. ${error.message}`,
      );
    state = structuredClone(initialState || createInitialState());
  }
  let queue = Promise.resolve();
  async function save(next) {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
    await rename(temp, file);
  }
  await save(state);
  return {
    file,
    read: () => structuredClone(state),
    transact(fn) {
      const operation = queue.then(async () => {
        const answer = await fn(structuredClone(state));
        if (!answer?.state)
          throw new Error("Transaction must return {state,result}.");
        await save(answer.state);
        state = structuredClone(answer.state);
        return structuredClone(answer);
      });
      queue = operation.catch(() => {});
      return operation;
    },
  };
}
export async function writeLiveScope(
  { requestId, brand, brief, sources },
  file = defaultStoreFile(),
) {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    throw new Error("Invalid live request ID.");
  const directory = path.join(path.dirname(file), "scopes");
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, `${requestId}.json`),
    JSON.stringify({
      requestId,
      brand,
      brief,
      sources,
      expiresAt: Date.now() + 15 * 60_000,
    }),
    { mode: 0o600 },
  );
}
export async function readLiveScope(requestId) {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("Invalid scope.");
  const scope = JSON.parse(
    await readFile(
      path.join(
        path.dirname(defaultStoreFile()),
        "scopes",
        `${requestId}.json`,
      ),
      "utf8",
    ),
  );
  if (scope.expiresAt < Date.now())
    throw new Error("This source scope expired.");
  if (!scope.sources.every((s) => s.brandId === scope.brand.id))
    throw new Error("Invalid brand scope.");
  return scope;
}
