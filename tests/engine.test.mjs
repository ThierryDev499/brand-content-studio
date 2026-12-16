import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, executeCommand } from "../shared/engine.mjs";
import { renderVisual } from "../shared/visuals.mjs";
import {
  fixture,
  generate,
  approve,
  approveAll,
  future,
  brandInput,
} from "./helpers.mjs";

const reviewError = (error) =>
  /approv|review|revision|stale|regenerat|validat|claim|source|evidence|banned|number|numeric/i.test(
    String(error.code) + " " + error.message,
  );

test("commands preserve input state and return an independent state", () => {
  const original = createInitialState();
  const before = structuredClone(original);
  const result = executeCommand(original, {
    type: "brand.upsert",
    payload: { brand: brandInput() },
  });
  assert.deepEqual(original, before);
  assert.notEqual(result.state, original);
  assert.equal(result.result.brand.name, "Luma Tools");
});

test("generation is isolated to the explicitly selected company sources", () => {
  const data = fixture();
  data.studio.command("brand.select", { brandId: data.otherBrand.id });
  const campaign = generate(data);
  assert.equal(campaign.brandId, data.brand.id);
  assert.equal(campaign.posts.length, 4);
  const content = JSON.stringify(campaign);
  assert.doesNotMatch(
    content,
    /HARBOR_ONLY_CANARY_ZYX|863 credits|47 reusable/,
  );
  assert.ok(
    content.includes(data.document.id),
    "The campaign must identify its real source document.",
  );
  assert.ok(
    !content.includes(data.otherDocument.id),
    "Another company document ID must not enter the evidence set.",
  );
});

test("unreviewed posts cannot be planned or exported", () => {
  const data = fixture();
  const campaign = generate(data);
  const post = campaign.posts[0];
  assert.throws(
    () =>
      data.studio.command("post.plan", {
        campaignId: campaign.id,
        postId: post.id,
        plannedAt: future(),
      }),
    reviewError,
  );
  assert.throws(
    () => data.studio.command("campaign.export", { campaignId: campaign.id }),
    reviewError,
  );
  campaign.posts
    .slice(0, -1)
    .forEach((item) => approve(data.studio, campaign, item));
  assert.throws(
    () => data.studio.command("campaign.export", { campaignId: campaign.id }),
    reviewError,
    "One unapproved channel must keep the pack blocked.",
  );
  approve(data.studio, campaign, campaign.posts.at(-1));
  const planned = data.studio.command("post.plan", {
    campaignId: campaign.id,
    postId: post.id,
    plannedAt: future(),
  }).post;
  assert.ok(planned.plannedAt);
  const pack = data.studio.command("campaign.export", {
    campaignId: campaign.id,
  }).pack;
  assert.ok(pack.files.some((file) => file.path.endsWith(".svg")));
  assert.ok(pack.manifest);
  assert.doesNotMatch(
    JSON.stringify(pack.manifest),
    /"status":"published"|"published":true/,
  );
});

test("copy and artwork edits invalidate the reviewed revision and its editorial plan", () => {
  for (const changes of [
    {
      body: "Luma Tools organizes approved company documents for marketing teams.",
    },
    { headline: "Approved knowledge, clear context" },
  ]) {
    const data = fixture();
    const campaign = generate(data);
    const post = campaign.posts[0];
    approveAll(data.studio, campaign);
    data.studio.command("post.plan", {
      campaignId: campaign.id,
      postId: post.id,
      plannedAt: future(),
    });
    const edited = data.studio.command("post.edit", {
      campaignId: campaign.id,
      postId: post.id,
      changes,
    }).post;
    assert.ok(edited.revision > post.revision);
    assert.ok(
      !edited.plannedAt,
      "An old editorial plan cannot remain approved after content changes.",
    );
    assert.throws(
      () => approve(data.studio, campaign, post),
      reviewError,
      "A stale review revision must fail.",
    );
    assert.throws(
      () =>
        data.studio.command("post.plan", {
          campaignId: campaign.id,
          postId: post.id,
          plannedAt: future(),
        }),
      reviewError,
    );
    assert.throws(
      () => data.studio.command("campaign.export", { campaignId: campaign.id }),
      reviewError,
    );
  }
});

test("identity updates make an already approved campaign stale", () => {
  const data = fixture();
  const campaign = generate(data);
  approveAll(data.studio, campaign);
  data.studio.command("brand.upsert", {
    brand: {
      ...data.brand,
      colors: { ...data.brand.colors, accent: "#CA8734" },
    },
  });
  assert.throws(
    () => data.studio.command("campaign.export", { campaignId: campaign.id }),
    reviewError,
  );
  assert.throws(
    () => approve(data.studio, campaign, campaign.posts[0]),
    reviewError,
  );
});

test("unsupported numeric and banned claims cannot be approved", () => {
  for (const claim of [
    "Customer retention increased by 87%.",
    "We deliver guaranteed revenue.",
  ]) {
    const data = fixture();
    const campaign = generate(data);
    const post = campaign.posts[0];
    let edited;
    try {
      edited = data.studio.command("post.edit", {
        campaignId: campaign.id,
        postId: post.id,
        changes: { body: post.body + "\n" + claim },
      }).post;
    } catch (error) {
      assert.ok(reviewError(error), error.message);
      continue;
    }
    assert.throws(
      () => approve(data.studio, campaign, edited),
      reviewError,
      "Human review cannot silently bypass a factual validation failure.",
    );
  }
});

test("SVG generation escapes untrusted copy as text and preserves canvas dimensions", () => {
  const data = fixture();
  const post = generate(data).posts[0];
  const malicious = {
    ...post,
    headline: '<script>alert("x")</script> & company',
    hook: "A & B <tools>",
    cta: '"><image href="https://evil.test/a" onerror="alert(1)">',
  };
  const visual = renderVisual(data.brand, malicious);
  assert.ok(visual.width > 0 && visual.height > 0);
  assert.match(visual.svg, /<svg\b/);
  assert.match(visual.svg, /&lt;script&gt;/);
  assert.match(visual.svg, /&amp;/);
  assert.doesNotMatch(
    visual.svg,
    /<script\b|<image\b|<foreignObject\b|<[^>]*\s(?:onload|onerror)\s*=/i,
  );
  assert.match(
    visual.svg,
    new RegExp('viewBox="0 0 ' + visual.width + " " + visual.height + '"'),
  );
});

test("brand colors reject CSS and attribute injection", () => {
  const data = fixture();
  for (const primary of [
    "url(https://evil.test/color)",
    '#123456" onload="alert(1)',
    "expression(alert(1))",
  ]) {
    assert.throws(
      () =>
        data.studio.command("brand.upsert", {
          brand: { ...data.brand, colors: { ...data.brand.colors, primary } },
        }),
      /color|hex|valid/i,
    );
  }
});

test("invalid XML control characters cannot reach an approved visual", () => {
  for (const field of ["headline", "altText", "body"]) {
    const data = fixture();
    const campaign = generate(data);
    let edited;
    try {
      edited = data.studio.command("post.edit", {
        campaignId: campaign.id,
        postId: campaign.posts[0].id,
        changes: { [field]: "Company\u0000 knowledge" },
      }).post;
    } catch (error) {
      assert.match(error.message, /text|control|valid|character/i);
      continue;
    }
    assert.throws(
      () => approve(data.studio, campaign, edited),
      reviewError,
      field + " must reject invalid XML characters before approval.",
    );
  }
});

test("live output cannot cite another brand even when the source ID is known", () => {
  const data = fixture();
  const draft = generate(data);
  const posts = draft.posts.map((post) =>
    Object.fromEntries(
      [
        "channel",
        "hook",
        "headline",
        "body",
        "cta",
        "hashtags",
        "altText",
        "imageCaption",
        "citations",
      ].map((key) => [key, post[key]]),
    ),
  );
  posts[0].citations = [data.otherDocument.id + ":c1"];
  const before = structuredClone(data.studio.state);
  assert.throws(
    () =>
      data.studio.command(
        "campaign.generate",
        { brandId: data.brand.id, brief: data.brief, mode: "live" },
        { liveOutput: { posts } },
      ),
    reviewError,
  );
  assert.deepEqual(
    data.studio.state,
    before,
    "A rejected live response cannot partially persist a campaign.",
  );
});

test("WhatsApp media captions have their own reviewed length constraint", () => {
  const data = fixture();
  const campaign = generate(data);
  const post = campaign.posts.find((item) => item.channel === "whatsapp");
  assert.ok(post.imageCaption.length > 0 && post.imageCaption.length <= 1024);
  const edited = data.studio.command("post.edit", {
    campaignId: campaign.id,
    postId: post.id,
    changes: { imageCaption: "a".repeat(1025) },
  }).post;
  assert.throws(() => approve(data.studio, campaign, edited), reviewError);
});

test("low contrast is a review blocker even when colors are valid hex", () => {
  const data = fixture();
  data.studio.command("brand.upsert", {
    brand: {
      ...data.brand,
      colors: { ...data.brand.colors, background: "#FFFFFF", text: "#EEEEEE" },
    },
  });
  assert.throws(
    () => generate(data),
    (error) =>
      /contrast/i.test(JSON.stringify(error.details) + " " + error.message),
  );
});
