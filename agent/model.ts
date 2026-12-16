import { defineDynamic } from "eve/models";
export const liveModel = defineDynamic(async () => {
  const apiKey = process.env.AI_GATEWAY_API_KEY,
    modelId = process.env.AI_GATEWAY_MODEL;
  if (process.env.ENABLE_LIVE_MODE !== "true" || !apiKey || !modelId)
    throw new Error(
      "Explicit Gateway configuration required; saved credentials are never used.",
    );
  const { createGateway } = await import("ai");
  return { model: createGateway({ apiKey })(modelId) };
});
