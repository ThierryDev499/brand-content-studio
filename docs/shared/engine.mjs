import { seedBrands, seedDocuments } from "./seed.mjs";
import {
  searchKnowledge,
  completePassages,
  tokenize,
  normalize,
} from "./retrieval.mjs";
import { CHANNELS, renderVisual } from "./visuals.mjs";

export class StudioError extends Error {
  constructor(code, message, status = 400, details) {
    super(message);
    this.name = "StudioError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
const fail = (code, message, status = 400, details) => {
  throw new StudioError(code, message, status, details);
};
const copy = (value) => structuredClone(value);
const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const fields = [
  "hook",
  "headline",
  "body",
  "cta",
  "hashtags",
  "altText",
  "imageCaption",
];
export const LIMITS = Object.freeze({
  maxDocuments: 30,
  maxTextLength: 50000,
  maxCampaigns: 60,
});
export function createInitialState() {
  return {
    version: 1,
    brands: copy(seedBrands),
    documents: copy(seedDocuments),
    campaigns: [],
    activeBrandId: seedBrands[0].id,
  };
}
function text(value, label, max, required = true) {
  if (
    typeof value !== "string" ||
    (required && !value.trim()) ||
    value.length > max ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)
  )
    fail(
      "INVALID_INPUT",
      `${label} must be ${required ? "1" : "0"}–${max} text characters.`,
    );
  return value.trim();
}
function getBrand(state, id) {
  return (
    state.brands.find((b) => b.id === id) ||
    fail("BRAND_NOT_FOUND", "Brand not found.", 404)
  );
}
function getPost(state, payload) {
  const campaign =
    state.campaigns.find((c) => c.id === payload.campaignId) ||
    fail("CAMPAIGN_NOT_FOUND", "Campaign not found.", 404);
  const post =
    campaign.posts.find((p) => p.id === payload.postId) ||
    fail("POST_NOT_FOUND", "Post not found.", 404);
  return { campaign, post };
}
function validBrand(input, id, revision) {
  if (!input || typeof input !== "object")
    fail("INVALID_BRAND", "A brand kit is required.");
  const brand = { id, revision };
  for (const [key, max] of Object.entries({
    name: 70,
    tagline: 120,
    audience: 400,
    tone: 240,
    website: 240,
    cta: 56,
  }))
    brand[key] = text(input[key], key, max);
  if (!["pt-BR", "en"].includes(input.language))
    fail("INVALID_BRAND", "Choose pt-BR or en.");
  brand.language = input.language;
  let url;
  try {
    url = new URL(brand.website);
  } catch {
    fail("INVALID_BRAND", "Use a valid http(s) website.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    fail("INVALID_BRAND", "Use a valid http(s) website without credentials.");
  brand.colors = {};
  for (const key of ["primary", "accent", "background", "text"]) {
    if (!/^#[0-9a-f]{6}$/i.test(input.colors?.[key] || ""))
      fail("INVALID_BRAND", "All palette colors must be six-digit hex colors.");
    brand.colors[key] = input.colors[key].toUpperCase();
  }
  if (!Array.isArray(input.bannedPhrases) || input.bannedPhrases.length > 30)
    fail("INVALID_BRAND", "Use up to 30 banned phrases.");
  brand.bannedPhrases = input.bannedPhrases.map((v) =>
    text(v, "Banned phrase", 100),
  );
  return brand;
}
function briefInput(input) {
  if (!input || typeof input !== "object")
    fail("INVALID_BRIEF", "A campaign brief is required.");
  return {
    topic: text(input.topic, "Topic", 180),
    goal: text(input.goal, "Goal", 240),
    audience: text(input.audience ?? "", "Audience", 400, false),
    notes: text(input.notes ?? "", "Notes", 1200, false),
  };
}
export function prepareCampaign(state, payload) {
  const brand = getBrand(state, payload.brandId),
    brief = briefInput(payload.brief);
  const sources = searchKnowledge(
    `${brief.topic} ${brief.goal} ${brief.notes}`,
    state.documents,
    brand.id,
    { limit: 5 },
  );
  if (!sources.length)
    fail(
      "NO_EVIDENCE",
      "No matching brand knowledge. Add a relevant document or choose a topic covered by this brand.",
      422,
    );
  return { brand: copy(brand), brief, sources: copy(sources) };
}
function numericTokens(value) {
  return [
    ...String(value).matchAll(
      /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)*(?:\s?%)?(?![\p{L}])/gu,
    ),
  ].map((m) => m[0].replace(/\s/g, "").replace(/,/g, "."));
}
export function postCopy(post) {
  return [
    post.hook,
    post.headline,
    post.body,
    post.cta,
    Array.isArray(post.hashtags) ? post.hashtags.join(" ") : "",
  ]
    .filter((v) => typeof v === "string" && v)
    .join("\n\n");
}
export const formatPostCaption = postCopy;
export function validatePost(brand, post, sources) {
  const errors = [],
    warnings = [],
    preset = CHANNELS[post.channel];
  if (!preset)
    return {
      valid: false,
      errors: ["Unknown channel."],
      warnings,
      charCount: 0,
      maxChars: 0,
      contrastRatio: 0,
    };
  for (const [key, max] of Object.entries({
    hook: 200,
    headline: 120,
    body: 4200,
    cta: 56,
    altText: 1000,
  }))
    if (
      typeof post[key] !== "string" ||
      !post[key].trim() ||
      post[key].length > max
    )
      errors.push(`${key} is required and must be within ${max} characters.`);
  if (
    fields.some(
      (key) =>
        typeof post[key] === "string" &&
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(post[key]),
    )
  )
    errors.push("Copy must not contain XML-invalid control characters.");
  if (
    post.channel === "whatsapp" &&
    (typeof post.imageCaption !== "string" ||
      !post.imageCaption.trim() ||
      post.imageCaption.length > 1024)
  )
    errors.push("WhatsApp image caption must contain 1–1,024 characters.");
  if (
    !Array.isArray(post.hashtags) ||
    post.hashtags.length > 8 ||
    post.hashtags.some(
      (v) => typeof v !== "string" || !/^#[\p{L}\p{N}_]{1,40}$/u.test(v),
    )
  )
    errors.push("Use up to eight valid hashtags.");
  const allText = fields
      .map((f) => (Array.isArray(post[f]) ? post[f].join(" ") : post[f] || ""))
      .join(" "),
    normalized = normalize(allText);
  for (const banned of brand.bannedPhrases)
    if (normalized.includes(normalize(banned)))
      errors.push(`Banned phrase: ${banned}`);
  if (
    !Array.isArray(post.citations) ||
    !post.citations.length ||
    post.citations.length > 8 ||
    post.citations.some(
      (id) =>
        typeof id !== "string" ||
        !sources.some((s) => s.id === id && s.brandId === brand.id),
    )
  )
    errors.push("Every post needs valid evidence from this brand.");
  const cited = Array.isArray(post.citations)
      ? sources.filter(
          (s) => post.citations.includes(s.id) && s.brandId === brand.id,
        )
      : [],
    supported = new Set(cited.flatMap((s) => numericTokens(s.text)));
  const unsupported = [
    ...new Set(numericTokens(allText).filter((n) => !supported.has(n))),
  ];
  if (unsupported.length)
    errors.push(`Unsupported numeric claim: ${unsupported.join(", ")}`);
  const charCount = postCopy(post).length;
  if (charCount > preset.maxChars)
    errors.push(
      `Copy exceeds ${preset.maxChars} characters for ${preset.label}.`,
    );
  let ratio = 0;
  try {
    ratio = renderVisual(brand, post).contrastRatio;
    if (ratio < 4.5)
      errors.push(
        `Text contrast ${ratio}:1 is below 4.5:1. Update the brand palette.`,
      );
  } catch {
    errors.push("Visual could not be rendered.");
  }
  if (post.channel === "whatsapp" && charCount > 1024)
    warnings.push(
      "This is a direct text message. A media caption would require a separate 1,024-character version.",
    );
  warnings.push(
    "Source membership and number checks do not prove claim meaning. Review the copy and visual before approval.",
  );
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    charCount,
    maxChars: preset.maxChars,
    contrastRatio: ratio,
  };
}
function demoPosts(brand, brief, sources) {
  const terms = new Set(tokenize(`${brief.topic} ${brief.goal}`));
  const choices = sources.flatMap((source) =>
    completePassages(source).map((sentence) => ({
      sentence,
      source,
      score: tokenize(sentence).filter((t) => terms.has(t)).length,
    })),
  );
  choices.sort((a, b) => b.score - a.score);
  const chosen = [],
    seen = new Set();
  for (const item of choices) {
    if (!seen.has(item.sentence)) {
      chosen.push(item);
      seen.add(item.sentence);
    }
    if (chosen.length === 2) break;
  }
  if (!chosen.length)
    fail(
      "NO_COMPLETE_EVIDENCE",
      "The matching document contains only incomplete passages. Add complete factual sentences.",
      422,
    );
  const en = brand.language === "en",
    facts = chosen.map((c) => c.sentence).join(" "),
    citations = [...new Set(chosen.map((c) => c.source.id))];
  const topic = brief.topic.replace(/[\r\n]/g, " ").slice(0, 105);
  const hashtag = Array.from(
    brand.name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}]/gu, ""),
  )
    .slice(0, 40)
    .join("");
  const hooks = en
    ? {
        instagram: "A closer look at what matters.",
        linkedin: "A useful idea for your next conversation.",
        whatsapp: "A quick idea from our team.",
        facebook: "Good ideas are worth sharing.",
      }
    : {
        instagram: "Pequenos detalhes. Novas possibilidades.",
        linkedin: "Uma ideia prática para sua próxima escolha.",
        whatsapp: "Uma ideia da nossa equipe para você.",
        facebook: "Boas ideias merecem uma conversa.",
      };
  return Object.keys(CHANNELS).map((channel) => ({
    channel,
    hook: hooks[channel],
    headline: topic,
    body:
      channel === "whatsapp"
        ? en
          ? `Hello! ${facts}`
          : `Olá! ${facts}`
        : facts,
    cta: brand.cta,
    hashtags: channel === "whatsapp" || !hashtag ? [] : [`#${hashtag}`],
    altText: en
      ? `${brand.name} creative about ${topic}. Text-led layout in the brand palette.`
      : `Peça da ${brand.name} sobre ${topic}. Composição tipográfica com a paleta da marca.`,
    imageCaption:
      channel === "whatsapp" ? `${chosen[0].sentence}\n\n${brand.cta}` : "",
    citations,
  }));
}
export function validateLiveOutput(output, brand, sources) {
  if (!output || !Array.isArray(output.posts) || output.posts.length !== 4)
    fail(
      "INVALID_LIVE_OUTPUT",
      "Live output must contain exactly four channel posts.",
      502,
    );
  const channels = new Set();
  for (const post of output.posts) {
    if (
      !post ||
      Object.keys(post).some(
        (k) => !["channel", ...fields, "citations"].includes(k),
      )
    )
      fail(
        "INVALID_LIVE_OUTPUT",
        "Live output contains unexpected fields.",
        502,
      );
    if (channels.has(post.channel) || !CHANNELS[post.channel])
      fail(
        "INVALID_LIVE_OUTPUT",
        "Live output must contain each channel exactly once.",
        502,
      );
    channels.add(post.channel);
    const validation = validatePost(brand, post, sources);
    if (!validation.valid)
      fail(
        "INVALID_LIVE_OUTPUT",
        "Live output failed brand and evidence validation.",
        502,
        validation.errors,
      );
  }
  return copy(output.posts);
}
function snapshot(post) {
  return JSON.stringify({
    channel: post.channel,
    ...Object.fromEntries(fields.map((k) => [k, post[k]])),
    citations: post.citations,
    visual: post.visual,
  });
}
function reviewed(campaign, post, brand) {
  return (
    campaign.brandRevision === brand.revision &&
    post.review?.status === "approved" &&
    post.review.approvedRevision === post.revision &&
    post.review.snapshot === snapshot(post) &&
    post.validation.valid
  );
}
export function executeCommand(original, command, context = {}) {
  if (
    !original ||
    original.version !== 1 ||
    !Array.isArray(original.brands) ||
    !command ||
    typeof command.type !== "string" ||
    !command.payload ||
    typeof command.payload !== "object" ||
    Array.isArray(command.payload)
  )
    fail("INVALID_COMMAND", "Invalid workspace command.");
  const state = copy(original),
    p = command.payload,
    now =
      typeof context.now === "function"
        ? context.now()
        : context.now || new Date().toISOString(),
    id = context.id || uid;
  let result;
  switch (command.type) {
    case "brand.select":
      getBrand(state, p.brandId);
      state.activeBrandId = p.brandId;
      result = { brandId: p.brandId };
      break;
    case "brand.upsert": {
      const existing = p.brand?.id ? getBrand(state, p.brand.id) : null;
      if (!existing && state.brands.length >= 12)
        fail("BRAND_LIMIT", "This workspace supports up to 12 brands.");
      const brand = validBrand(
        p.brand,
        existing?.id || id(),
        existing ? existing.revision + 1 : 1,
      );
      if (existing) {
        state.brands[state.brands.findIndex((b) => b.id === brand.id)] = brand;
        for (const campaign of state.campaigns.filter(
          (c) => c.brandId === brand.id,
        ))
          for (const post of campaign.posts) {
            post.review = { status: "draft" };
            post.plannedAt = null;
          }
      } else state.brands.push(brand);
      state.activeBrandId = brand.id;
      result = { brand };
      break;
    }
    case "document.add": {
      getBrand(state, p.brandId);
      const raw = text(p.text, "Document", LIMITS.maxTextLength);
      if (
        typeof p.filename !== "string" ||
        !/^.{1,160}\.(txt|md)$/i.test(p.filename) ||
        /[\\/\u0000]/.test(p.filename)
      )
        fail("INVALID_DOCUMENT", "Choose a plain .txt or .md filename.");
      if (
        state.documents.filter((d) => d.brandId === p.brandId).length >=
        LIMITS.maxDocuments
      )
        fail("DOCUMENT_LIMIT", "Each brand supports up to 30 documents.");
      const document = {
        id: id(),
        brandId: p.brandId,
        filename: p.filename,
        title: text(
          p.title || p.filename.replace(/\.(txt|md)$/i, ""),
          "Title",
          120,
        ),
        text: raw,
        createdAt: now,
        source: "upload",
      };
      state.documents.push(document);
      result = { document };
      break;
    }
    case "campaign.generate": {
      if (state.campaigns.length >= LIMITS.maxCampaigns)
        fail(
          "CAMPAIGN_LIMIT",
          "This local workspace supports up to 60 campaigns.",
        );
      if (!["demo", "live"].includes(p.mode))
        fail("INVALID_MODE", "Choose demo or live mode.");
      const { brand, brief, sources } = prepareCampaign(state, p);
      if (p.mode === "live" && !context.liveOutput)
        fail(
          "LIVE_NOT_CONFIGURED",
          "Live generation requires the explicitly configured local Eve service.",
          503,
        );
      const raw =
        p.mode === "live"
          ? validateLiveOutput(context.liveOutput, brand, sources)
          : demoPosts(brand, brief, sources);
      const posts = raw.map((post) => {
        const visual = renderVisual(brand, post),
          validation = validatePost(brand, post, sources);
        if (!validation.valid)
          fail(
            "GENERATION_VALIDATION",
            "Draft failed brand and evidence validation. Adjust the brief or brand kit.",
            422,
            validation.errors,
          );
        return {
          ...post,
          id: id(),
          revision: 1,
          visual,
          review: { status: "draft" },
          plannedAt: null,
          validation,
        };
      });
      const campaign = {
        id: id(),
        brandId: brand.id,
        brandRevision: brand.revision,
        brandSnapshot: brand,
        brief,
        mode: p.mode,
        createdAt: now,
        sources,
        posts,
        trace: [
          {
            stage: "scope",
            label: "Brand scope",
            detail: `Knowledge restricted to ${brand.name}.`,
            status: "completed",
          },
          {
            stage: "retrieve",
            label: "BM25 retrieval",
            detail: `${sources.length} immutable source passages selected.`,
            status: "completed",
          },
          {
            stage: "compose",
            label:
              p.mode === "demo" ? "Template composition" : "Live Eve execution",
            detail:
              p.mode === "demo"
                ? "Language templates + exact source sentences. No model or autonomous agents were run."
                : "Configured Eve coordinator, copywriter and reviewer; see actual events below.",
            status: "completed",
          },
          ...(p.mode === "live" && Array.isArray(context.liveOutput.trace)
            ? context.liveOutput.trace
            : []),
          {
            stage: "validate",
            label: "Brand and evidence checks",
            detail:
              "Allowed source IDs, numeric claims, banned phrases, editorial lengths and text contrast checked. Human review still required.",
            status: "completed",
          },
        ],
      };
      state.campaigns.unshift(campaign);
      result = { campaign };
      break;
    }
    case "post.edit": {
      const { campaign, post } = getPost(state, p);
      if (
        !p.changes ||
        typeof p.changes !== "object" ||
        Array.isArray(p.changes) ||
        !Object.keys(p.changes).length ||
        Object.keys(p.changes).some((k) => !fields.includes(k))
      )
        fail("INVALID_EDIT", "Only copy fields can be edited.");
      for (const [key, value] of Object.entries(p.changes)) {
        if (key === "hashtags") {
          if (
            !Array.isArray(value) ||
            value.some((v) => typeof v !== "string") ||
            value.length > 8
          )
            fail(
              "INVALID_EDIT",
              "Hashtags must be an array of up to eight strings.",
            );
        } else if (
          typeof value !== "string" ||
          value.length > 5000 ||
          /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)
        )
          fail(
            "INVALID_EDIT",
            "Copy fields must be valid text within 5,000 characters.",
          );
        post[key] = copy(value);
      }
      post.revision++;
      post.visual = renderVisual(campaign.brandSnapshot, post);
      post.validation = validatePost(
        campaign.brandSnapshot,
        post,
        campaign.sources,
      );
      post.review = { status: "draft" };
      post.plannedAt = null;
      result = { post };
      break;
    }
    case "post.approve": {
      const { campaign, post } = getPost(state, p),
        brand = getBrand(state, campaign.brandId);
      if (campaign.brandRevision !== brand.revision)
        fail(
          "STALE_BRAND",
          "Brand identity changed. Regenerate this campaign before review.",
          409,
        );
      if (p.confirmed !== true || p.expectedRevision !== post.revision)
        fail(
          "REVIEW_CONFLICT",
          "Confirm the exact current copy and visual revision.",
          409,
        );
      post.validation = validatePost(
        campaign.brandSnapshot,
        post,
        campaign.sources,
      );
      if (!post.validation.valid)
        fail(
          "REVIEW_VALIDATION",
          "Resolve the content checks before approval.",
          422,
          post.validation.errors,
        );
      post.review = {
        status: "approved",
        approvedAt: now,
        approvedRevision: post.revision,
        snapshot: snapshot(post),
      };
      result = { post };
      break;
    }
    case "post.plan": {
      const { campaign, post } = getPost(state, p);
      if (!reviewed(campaign, post, getBrand(state, campaign.brandId)))
        fail(
          "APPROVAL_REQUIRED",
          "Review the exact content and visual before editorial planning.",
          409,
        );
      const date = new Date(p.plannedAt);
      if (
        typeof p.plannedAt !== "string" ||
        !Number.isFinite(date.getTime()) ||
        date.getTime() <= new Date(now).getTime()
      )
        fail("INVALID_DATE", "Choose a future editorial planning date.");
      post.plannedAt = date.toISOString();
      result = { post };
      break;
    }
    case "campaign.export": {
      const campaign =
          state.campaigns.find((c) => c.id === p.campaignId) ||
          fail("CAMPAIGN_NOT_FOUND", "Campaign not found.", 404),
        brand = getBrand(state, campaign.brandId);
      if (!campaign.posts.every((post) => reviewed(campaign, post, brand)))
        fail(
          "APPROVAL_REQUIRED",
          "Review all four current posts and visuals before exporting.",
          409,
        );
      const manifest = {
        schemaVersion: 1,
        kind: "reviewed-editorial-package",
        campaignId: campaign.id,
        brandId: campaign.brandId,
        brandRevision: campaign.brandRevision,
        brand: campaign.brandSnapshot,
        brief: campaign.brief,
        mode: campaign.mode,
        createdAt: now,
        postingPerformed: false,
        visualFormat:
          "Editable SVG master; convert to a supported raster format before social upload.",
        planning:
          "Local editorial planning only. No account connection, scheduling service, publishing or sending is performed.",
        posts: campaign.posts.map((post) => ({
          channel: post.channel,
          revision: post.revision,
          copy: postCopy(post),
          hook: post.hook,
          headline: post.headline,
          body: post.body,
          cta: post.cta,
          hashtags: post.hashtags,
          altText: post.altText,
          citations: post.citations,
          approvedAt: post.review.approvedAt,
          plannedAt: post.plannedAt,
          visualPath: `visuals/${post.channel}.svg`,
          width: post.visual.width,
          height: post.visual.height,
        })),
        provenance: campaign.sources,
        validationLimit:
          "Source membership and numeric checks are mechanical; meaning and suitability were reviewed by the user.",
      };
      manifest.posts.forEach((entry, index) => {
        if (entry.channel === "whatsapp") {
          entry.textBody = postCopy(campaign.posts[index]);
          entry.imageCaption = campaign.posts[index].imageCaption;
        }
      });
      const files = [
        {
          path: "manifest.json",
          mimeType: "application/json",
          content: JSON.stringify(manifest, null, 2),
        },
        ...campaign.posts.flatMap((post) => [
          {
            path: `copy/${post.channel}.txt`,
            mimeType: "text/plain",
            content: postCopy(post),
          },
          {
            path: `visuals/${post.channel}.svg`,
            mimeType: "image/svg+xml",
            content: post.visual.svg,
          },
          ...(post.channel === "whatsapp"
            ? [
                {
                  path: "copy/whatsapp-image-caption.txt",
                  mimeType: "text/plain",
                  content: post.imageCaption,
                },
              ]
            : []),
        ]),
      ];
      result = { pack: { manifest, files } };
      break;
    }
    default:
      fail("UNKNOWN_COMMAND", "Unknown command.");
  }
  return { state, result: copy(result) };
}
