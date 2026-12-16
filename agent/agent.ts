import { defineAgent } from "eve";
import { liveModel } from "./model.js";
export default defineAgent({
  model: liveModel,
  defaultTools: false,
  tool: false,
  limits: {
    sessionTimeoutMs: 180000,
    sessionUsage: ({ window }) =>
      window.inputTokens - window.cacheReadTokens >= 30000 ||
      window.outputTokens >= 5000 ||
      (window.costUsd ?? 0) >= 0.15,
  },
});
