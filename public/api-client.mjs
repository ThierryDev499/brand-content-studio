import { STATIC_DEMO } from "./runtime-config.js";

const STORAGE_KEY = "brand-content-studio:fictional-workspace:v1";
const browserHealth = () => ({
  mode: "browser",
  storage: "localStorage",
  demo: "Template and passage-based; no model calls.",
  live: { enabled: false, configured: false },
  publishing: false,
});
const loadEngine = () =>
  import(
    new URL(import.meta.url).protocol === "file:"
      ? "../shared/engine.mjs"
      : "./shared/engine.mjs"
  );
function defaultStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Same state machine as the backend; storage/fetch are injectable for parity tests. */
export function createStudioClient(options = {}) {
  const storage = options.storage ?? defaultStorage();
  const fetcher = options.fetcher ?? globalThis.fetch?.bind(globalThis);
  const staticDemo = options.staticDemo ?? STATIC_DEMO;
  let state,
    health,
    transport = "browser",
    storageAvailable = Boolean(storage);
  async function request(path, body) {
    const response = await fetcher(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      signal: AbortSignal.timeout(100000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        result.error?.message ||
          result.error ||
          result.message ||
          "The workspace could not complete that action.",
      );
      error.code = result.code || result.error?.code;
      error.details = result.details || result.error?.details;
      error.status = response.status;
      throw error;
    }
    return result;
  }
  function persist() {
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state }));
    } catch {
      storageAvailable = false;
    }
  }
  async function bootstrap() {
    if (!staticDemo && fetcher) {
      try {
        const result = await request("/api/bootstrap");
        if (!result.state?.brands || !result.health)
          throw new Error("The server returned an invalid workspace.");
        state = result.state;
        health = result.health;
        transport = "api";
        return { state, health };
      } catch (error) {
        if (error.status && error.status !== 404) throw error;
      }
    }
    const engine = await loadEngine();
    state = engine.createInitialState();
    if (storage)
      try {
        const saved = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
        if (
          saved?.version === 1 &&
          saved.state?.version === 1 &&
          Array.isArray(saved.state.brands) &&
          Array.isArray(saved.state.documents) &&
          Array.isArray(saved.state.campaigns)
        )
          state = saved.state;
      } catch {
        storageAvailable = false;
      }
    health = browserHealth();
    transport = "browser";
    return { state, health };
  }
  async function command(command) {
    if (!state) await bootstrap();
    if (transport === "api") {
      const response = await request("/api/command", command);
      state = response.state;
      return response;
    }
    if (
      command?.type === "campaign.generate" &&
      command.payload?.mode === "live"
    ) {
      const error = new Error(
        "Live AI is unavailable in the public demonstration. Template demo performs real source retrieval without a model.",
      );
      error.code = "LIVE_NOT_CONFIGURED";
      throw error;
    }
    const engine = await loadEngine();
    const response = engine.executeCommand(state, command);
    state = response.state;
    persist();
    return response;
  }
  return {
    bootstrap,
    command,
    get transport() {
      return transport;
    },
    get storageAvailable() {
      return storageAvailable;
    },
    get state() {
      return state;
    },
    get health() {
      return health;
    },
  };
}

export { STORAGE_KEY };
