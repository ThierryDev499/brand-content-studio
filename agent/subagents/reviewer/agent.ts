import { defineAgent } from "eve";
import { liveModel } from "../../model.js";
export default defineAgent({
  description:
    "Review proposed channel drafts against allowed brand evidence, banned phrases, unsupported claims, copy lengths and actual source meaning. Never approve or publish.",
  model: liveModel,
  defaultTools: false,
});
