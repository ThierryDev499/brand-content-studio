import { defineAgent } from "eve";
import { liveModel } from "../../model.js";
export default defineAgent({
  description:
    "Write natural brand-specific channel drafts from immutable scoped source facts. Preserve supported claims and return source IDs for each post.",
  model: liveModel,
  defaultTools: false,
});
