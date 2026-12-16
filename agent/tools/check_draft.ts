import { defineTool } from "eve/tools";
import { z } from "zod";
import { scoped } from "../lib/scope.js";
import { validatePost } from "../../shared/engine.mjs";
export default defineTool({
  description:
    "Check a proposed draft against brand banned phrases, source membership, supported numeric claims, editorial lengths and text contrast. This does not prove semantic correctness or approve content.",
  inputSchema: z.object({
    requestId: z.string().uuid(),
    post: z.object({
      channel: z.enum(["instagram", "linkedin", "whatsapp", "facebook"]),
      hook: z.string(),
      headline: z.string(),
      body: z.string(),
      cta: z.string(),
      hashtags: z.array(z.string()),
      altText: z.string(),
      imageCaption: z.string(),
      citations: z.array(z.string()),
    }),
  }),
  async execute({ requestId, post }) {
    const scope = await scoped(requestId, "check_draft");
    return validatePost(scope.brand, post, scope.sources);
  },
});
