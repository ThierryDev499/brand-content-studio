import test from "node:test";
import assert from "node:assert/strict";
import {
  brandInput,
  session,
  generate,
  approveAll,
  startApp,
} from "./helpers.mjs";
import { executeCommand, validateLiveOutput } from "../shared/engine.mjs";
import { createStore } from "../lib/store.mjs";
import { createStudioClient, STORAGE_KEY } from "../public/api-client.mjs";

const longName =
  "Luma International Software and Product Design Automation Studio";
const documentInput = {
  filename: "brand-workspace.txt",
  title: "Reusable marketing templates",
  text: "The studio organizes approved documents for marketing teams. Reusable templates keep source evidence visible during human review.",
};
const brief = {
  topic: "Reusable templates for marketing teams",
  goal: "Explain documented workspace capabilities",
};

function company(name) {
  const studio = session();
  const brand = studio.command("brand.upsert", {
    brand: brandInput(name),
  }).brand;
  studio.command("document.add", { ...documentInput, brandId: brand.id });
  return { studio, brand, brief };
}

function assertIdentityAndChannels(campaign, name) {
  assert.equal(campaign.brandSnapshot.name, name);
  assert.deepEqual(campaign.posts.map((post) => post.channel).sort(), [
    "facebook",
    "instagram",
    "linkedin",
    "whatsapp",
  ]);
  for (const post of campaign.posts) {
    assert.equal(
      post.validation.valid,
      true,
      JSON.stringify(post.validation.errors),
    );
    assert.ok(
      post.visual.svg.includes(">" + name + "</text>"),
      "The full brand identity must remain in the visible artwork text.",
    );
    if (post.channel === "whatsapp") assert.deepEqual(post.hashtags, []);
  }
}

function socialPosts(campaign) {
  return campaign.posts.filter((post) => post.channel !== "whatsapp");
}

test("an accepted long brand name generates four reviewable posts without shortening its identity", () => {
  const data = company(longName);
  assert.equal(data.brand.name, longName);
  const campaign = generate(data);
  assertIdentityAndChannels(campaign, longName);
  for (const post of socialPosts(campaign)) {
    assert.equal(post.hashtags.length, 1);
    assert.equal(Array.from(post.hashtags[0].slice(1)).length, 40);
    assert.match(post.hashtags[0], /^#[\p{L}\p{N}_]+$/u);
  }
  approveAll(data.studio, campaign);
  const pack = data.studio.command("campaign.export", {
    campaignId: campaign.id,
  }).pack;
  assert.equal(pack.manifest.brand.name, longName);
  assert.equal(pack.manifest.postingPerformed, false);
});

test("derived hashtags respect the forty-code-point boundary without splitting supplementary letters", () => {
  const names = [
    "A".repeat(40),
    "B".repeat(41),
    "𐐀".repeat(20) + "A".repeat(20),
    "𐐀".repeat(20) + "B".repeat(21),
  ];
  for (const name of names) {
    const campaign = generate(company(name));
    assertIdentityAndChannels(campaign, name);
    for (const post of socialPosts(campaign)) {
      assert.equal(post.hashtags.length, 1);
      const token = post.hashtags[0].slice(1);
      assert.equal(Array.from(token).length, 40);
      assert.ok(
        name.startsWith(token),
        "A generated tag must preserve the beginning of this already-normalized brand name.",
      );
      if (Array.from(name).length === 40)
        assert.equal(post.hashtags[0], "#" + name);
      assert.match(post.hashtags[0], /^#[\p{L}\p{N}_]{40}$/u);
    }
  }
});

test("normalization preserves readable brand identity while ligatures are bounded and punctuation-only names omit tags", () => {
  const normalized = generate(company("Café ﬁnance Ångström"));
  assertIdentityAndChannels(normalized, "Café ﬁnance Ångström");
  for (const post of socialPosts(normalized))
    assert.deepEqual(post.hashtags, ["#CafefinanceAngstrom"]);

  const ligatureName = "ﬃ".repeat(14);
  const expanded = generate(company(ligatureName));
  assertIdentityAndChannels(expanded, ligatureName);
  for (const post of socialPosts(expanded)) {
    assert.equal(
      Array.from(post.hashtags[0].slice(1)).length,
      40,
      "The bound applies after compatibility ligatures expand.",
    );
    assert.match(post.hashtags[0], /^#[fi]+$/);
  }

  const punctuation = generate(company("!!!...---"));
  assertIdentityAndChannels(punctuation, "!!!...---");
  assert.ok(punctuation.posts.every((post) => post.hashtags.length === 0));
});

test("manual and live hashtags exceeding forty code points remain validation failures", () => {
  for (const oversized of [
    "#" + "M".repeat(41),
    "#" + "𐐀".repeat(20) + "A".repeat(21),
  ]) {
    const data = company("Luma Tools");
    const campaign = generate(data);
    const post = campaign.posts.find((item) => item.channel === "instagram");
    const edited = data.studio.command("post.edit", {
      campaignId: campaign.id,
      postId: post.id,
      changes: { hashtags: [oversized] },
    }).post;
    assert.deepEqual(
      edited.hashtags,
      [oversized],
      "The automatic brand-tag fix must not silently rewrite an operator's manual copy.",
    );
    assert.equal(edited.validation.valid, false);
    assert.ok(edited.validation.errors.some((error) => /hashtag/i.test(error)));
    assert.throws(
      () =>
        data.studio.command("post.approve", {
          campaignId: campaign.id,
          postId: post.id,
          expectedRevision: edited.revision,
          confirmed: true,
        }),
      (error) =>
        error.code === "REVIEW_VALIDATION" &&
        error.details.some((detail) => /hashtag/i.test(detail)),
    );

    const keys = [
      "channel",
      "hook",
      "headline",
      "body",
      "cta",
      "hashtags",
      "altText",
      "imageCaption",
      "citations",
    ];
    const output = {
      posts: campaign.posts.map((item) =>
        Object.fromEntries(keys.map((key) => [key, item[key]])),
      ),
    };
    assert.equal(
      validateLiveOutput(output, data.brand, campaign.sources).length,
      4,
      "The supported fixture must validate before injecting the bad live hashtag.",
    );
    output.posts.find((item) => item.channel === "instagram").hashtags = [
      oversized,
    ];
    assert.throws(
      () => validateLiveOutput(output, data.brand, campaign.sources),
      (error) =>
        error.code === "INVALID_LIVE_OUTPUT" &&
        error.details.some((detail) => /hashtag/i.test(detail)),
    );
  }
});

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
  };
}

async function reviewedFlow(client) {
  const { health } = await client.bootstrap();
  assert.equal(health.publishing, false);
  const brand = (
    await client.command({
      type: "brand.upsert",
      payload: { brand: brandInput(longName) },
    })
  ).result.brand;
  await client.command({
    type: "document.add",
    payload: { ...documentInput, brandId: brand.id },
  });
  const campaign = (
    await client.command({
      type: "campaign.generate",
      payload: { brandId: brand.id, brief, mode: "demo" },
    })
  ).result.campaign;
  assertIdentityAndChannels(campaign, longName);
  await assert.rejects(
    () =>
      client.command({
        type: "campaign.export",
        payload: { campaignId: campaign.id },
      }),
    (error) => error.code === "APPROVAL_REQUIRED",
  );
  for (const post of campaign.posts)
    await client.command({
      type: "post.approve",
      payload: {
        campaignId: campaign.id,
        postId: post.id,
        expectedRevision: post.revision,
        confirmed: true,
      },
    });
  const pack = (
    await client.command({
      type: "campaign.export",
      payload: { campaignId: campaign.id },
    })
  ).result.pack;
  return { campaign, pack };
}

test("long-name API and browser flows agree through review, persistence and content-pack export", async (t) => {
  const app = await startApp(t);
  let apiCalls = 0,
    browserCalls = 0;
  const apiClient = createStudioClient({
    staticDemo: false,
    storage: memoryStorage(),
    fetcher: (resource, options) => {
      const target = new URL(resource, app.base);
      assert.equal(
        target.origin,
        app.base,
        "The API test must stay on its own loopback server.",
      );
      apiCalls++;
      return fetch(target, options);
    },
  });
  const storage = memoryStorage();
  const browserOptions = {
    staticDemo: true,
    storage,
    fetcher: async () => {
      browserCalls++;
      throw new Error(
        "The static demo must not make a network or model request.",
      );
    },
  };
  const browserClient = createStudioClient(browserOptions);
  const [api, browser] = await Promise.all([
    reviewedFlow(apiClient),
    reviewedFlow(browserClient),
  ]);
  const postContent = (campaign) =>
    campaign.posts.map(({ id, citations, ...post }) => post);
  assert.deepEqual(postContent(api.campaign), postContent(browser.campaign));
  const artifacts = (pack) =>
    pack.files.filter((file) => file.mimeType !== "application/json");
  assert.deepEqual(artifacts(api.pack), artifacts(browser.pack));
  for (const pack of [api.pack, browser.pack]) {
    assert.equal(pack.manifest.brand.name, longName);
    assert.equal(pack.manifest.posts.length, 4);
    assert.equal(pack.manifest.postingPerformed, false);
    for (const post of pack.manifest.posts) {
      assert.ok(post.approvedAt);
      assert.ok(
        post.hashtags.every((tag) => Array.from(tag.slice(1)).length <= 40),
      );
      if (post.channel === "whatsapp") assert.deepEqual(post.hashtags, []);
    }
  }

  const reopenedStore = await createStore({ file: app.file });
  const persistedApi = reopenedStore.read();
  const savedCampaign = persistedApi.campaigns.find(
    (item) => item.id === api.campaign.id,
  );
  assertIdentityAndChannels(savedCampaign, longName);
  assert.ok(
    savedCampaign.posts.every((post) => post.review.status === "approved"),
  );
  const apiAgain = executeCommand(persistedApi, {
    type: "campaign.export",
    payload: { campaignId: savedCampaign.id },
  }).result.pack;
  assert.deepEqual(artifacts(apiAgain), artifacts(api.pack));

  assert.ok(storage.getItem(STORAGE_KEY));
  const reopenedBrowser = createStudioClient(browserOptions);
  const reloaded = await reopenedBrowser.bootstrap();
  const browserCampaign = reloaded.state.campaigns.find(
    (item) => item.id === browser.campaign.id,
  );
  assertIdentityAndChannels(browserCampaign, longName);
  assert.ok(
    browserCampaign.posts.every((post) => post.review.status === "approved"),
  );
  const browserAgain = (
    await reopenedBrowser.command({
      type: "campaign.export",
      payload: { campaignId: browserCampaign.id },
    })
  ).result.pack;
  assert.deepEqual(artifacts(browserAgain), artifacts(browser.pack));
  assert.ok(apiCalls > 0);
  assert.equal(browserCalls, 0);
});
