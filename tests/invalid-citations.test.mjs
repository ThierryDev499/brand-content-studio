import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  executeCommand,
  StudioError,
  validateLiveOutput,
  validatePost,
} from "../shared/engine.mjs";
import { approveAll, fixture, generate, startApp } from "./helpers.mjs";

function livePosts(campaign) {
  return campaign.posts.map((post) =>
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
      ].map((key) => [key, structuredClone(post[key])]),
    ),
  );
}

const invalidLiveOutput = (error) =>
  error instanceof StudioError &&
  error.code === "INVALID_LIVE_OUTPUT" &&
  error.status === 502 &&
  error.details.some((detail) =>
    /valid evidence from this brand/i.test(detail),
  );

const malformedCitations = [
  ["object", () => ({})],
  ["array-like object", (id) => ({ 0: id, length: 1 })],
  ["number", () => 7],
  ["boolean", () => true],
  ["single source string", (id) => id],
  ["null", () => null],
  ["missing", () => undefined],
  ["empty array", () => []],
  ["mixed-type array", (id) => [id, 7]],
];

for (const [label, citations] of malformedCitations) {
  test(`invalid ${label} citations produce a controlled live error without changing reviewed state`, () => {
    const data = fixture();
    const campaign = generate(data);
    approveAll(data.studio, campaign);
    const beforePack = data.studio.command("campaign.export", {
      campaignId: campaign.id,
    }).pack;
    const beforeState = structuredClone(data.studio.state);
    const posts = livePosts(campaign);
    posts[0].citations = citations(campaign.sources[0].id);
    posts[0].body = "The workspace includes 12 reusable templates.";

    const validation = validatePost(data.brand, posts[0], campaign.sources);
    assert.equal(validation.valid, false);
    assert.ok(
      validation.errors.some((error) =>
        /valid evidence from this brand/i.test(error),
      ),
    );
    if (!Array.isArray(posts[0].citations))
      assert.ok(
        validation.errors.includes("Unsupported numeric claim: 12"),
        "A malformed container cannot lend evidence to numeric claims.",
      );
    assert.throws(
      () => validateLiveOutput({ posts }, data.brand, campaign.sources),
      invalidLiveOutput,
    );
    assert.throws(
      () =>
        executeCommand(
          data.studio.state,
          {
            type: "campaign.generate",
            payload: {
              brandId: data.brand.id,
              brief: data.brief,
              mode: "live",
            },
          },
          { liveOutput: { posts } },
        ),
      invalidLiveOutput,
    );
    assert.deepEqual(data.studio.state, beforeState);
    assert.deepEqual(
      data.studio.command("campaign.export", {
        campaignId: campaign.id,
      }).pack,
      beforePack,
    );
  });
}

test("valid four-channel live citations retain brand scope and require their own approval", () => {
  const data = fixture();
  const existing = generate(data);
  approveAll(data.studio, existing);
  const beforeState = structuredClone(data.studio.state);
  const posts = livePosts(existing);
  assert.deepEqual(
    validateLiveOutput({ posts }, data.brand, existing.sources),
    posts,
  );

  const generated = data.studio.command(
    "campaign.generate",
    { brandId: data.brand.id, brief: data.brief, mode: "live" },
    { liveOutput: { posts } },
  ).campaign;
  assert.equal(generated.mode, "live");
  assert.deepEqual(generated.posts.map((post) => post.channel).sort(), [
    "facebook",
    "instagram",
    "linkedin",
    "whatsapp",
  ]);
  assert.ok(generated.posts.every((post) => post.review.status === "draft"));
  assert.ok(
    generated.sources.every((source) => source.brandId === data.brand.id),
  );
  assert.ok(!JSON.stringify(generated).includes("HARBOR_ONLY_CANARY_ZYX"));
  assert.deepEqual(
    data.studio.state.campaigns.find((campaign) => campaign.id === existing.id),
    beforeState.campaigns.find((campaign) => campaign.id === existing.id),
  );
  assert.throws(
    () => data.studio.command("campaign.export", { campaignId: generated.id }),
    (error) => error.code === "APPROVAL_REQUIRED" && error.status === 409,
  );
  approveAll(data.studio, generated);
  const pack = data.studio.command("campaign.export", {
    campaignId: generated.id,
  }).pack;
  assert.equal(pack.manifest.posts.length, 4);
  assert.ok(
    pack.manifest.provenance.every(
      (source) => source.brandId === data.brand.id,
    ),
  );
  assert.equal(pack.manifest.postingPerformed, false);
});

test("HTTP invalid live citation shape returns 502 without replacing reviewed content and permits retry", async (t) => {
  const data = fixture();
  const existing = generate(data);
  approveAll(data.studio, existing);
  const initialState = structuredClone(data.studio.state);
  const posts = livePosts(existing);
  let invalid = true;
  let calls = 0;
  const app = await startApp(t, {
    initialState,
    env: {
      ENABLE_LIVE_MODE: "true",
      AI_GATEWAY_API_KEY: "fictional-test-only",
      AI_GATEWAY_MODEL: "test/model",
      EVE_SERVER_URL: "http://127.0.0.1:4192",
    },
    liveRunner: async () => {
      calls++;
      const output = { posts: structuredClone(posts) };
      if (invalid) output.posts[0].citations = {};
      return output;
    },
  });
  const persisted = await readFile(app.file, "utf8");
  const payload = { brandId: data.brand.id, brief: data.brief, mode: "live" };
  const rejected = await app.request("campaign.generate", payload);
  assert.equal(rejected.response.status, 502);
  assert.equal(rejected.data.error.code, "INVALID_LIVE_OUTPUT");
  assert.ok(
    rejected.data.error.details.some((detail) =>
      /valid evidence from this brand/i.test(detail),
    ),
  );
  assert.deepEqual(app.store.read(), initialState);
  assert.equal(await readFile(app.file, "utf8"), persisted);
  const previousPack = executeCommand(
    app.store.read(),
    {
      type: "campaign.export",
      payload: { campaignId: existing.id },
    },
    { now: "2026-12-30T12:00:00.000Z" },
  ).result.pack;
  assert.equal(previousPack.manifest.posts.length, 4);
  assert.ok(previousPack.manifest.posts.every((post) => post.approvedAt));

  invalid = false;
  const accepted = await app.request("campaign.generate", payload);
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.data.result.campaign.mode, "live");
  assert.equal(accepted.data.result.campaign.posts.length, 4);
  assert.ok(
    accepted.data.result.campaign.posts.every(
      (post) => post.review.status === "draft",
    ),
  );
  assert.equal(
    app.store.read().campaigns.length,
    initialState.campaigns.length + 1,
  );
  assert.deepEqual(
    app.store.read().campaigns.find((campaign) => campaign.id === existing.id),
    initialState.campaigns.find((campaign) => campaign.id === existing.id),
  );
  assert.equal(
    calls,
    2,
    "Only the provided fake runner is used, once per explicit request.",
  );
});
