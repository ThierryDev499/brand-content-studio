import test from "node:test";
import assert from "node:assert/strict";
import { createStudioClient, STORAGE_KEY } from "../public/api-client.mjs";
import { executeCommand, formatPostCaption } from "../shared/engine.mjs";
import { startApp } from "./helpers.mjs";

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    items,
  };
}

function campaignContent(campaign) {
  return {
    brandId: campaign.brandId,
    brandRevision: campaign.brandRevision,
    brief: campaign.brief,
    mode: campaign.mode,
    sources: campaign.sources,
    posts: campaign.posts.map(({ id, review, plannedAt, ...post }) => post),
  };
}

test("public demo uses the canonical engine without contacting a server or model", async () => {
  let networkCalls = 0;
  const storage = memoryStorage();
  const client = createStudioClient({
    staticDemo: true,
    storage,
    fetcher: async () => {
      networkCalls++;
      throw new Error("No network is allowed for this public demo test.");
    },
  });
  const initial = await client.bootstrap();
  assert.equal(initial.health.publishing, false);
  assert.equal(initial.health.live.enabled, false);
  const brand = initial.state.brands.find((item) => item.id === "northline");
  const document = initial.state.documents.find(
    (item) => item.brandId === brand.id,
  );
  const command = {
    type: "campaign.generate",
    payload: {
      brandId: brand.id,
      mode: "demo",
      brief: {
        topic: document.title,
        goal: "Explain the documented company services",
      },
    },
  };
  const expected = executeCommand(initial.state, command);
  const actual = await client.command(command);
  assert.deepEqual(
    campaignContent(actual.result.campaign),
    campaignContent(expected.result.campaign),
  );
  assert.equal(networkCalls, 0);
  assert.equal(client.transport, "browser");
  assert.ok(storage.getItem(STORAGE_KEY));
  await assert.rejects(
    () =>
      client.command({
        ...command,
        payload: { ...command.payload, mode: "live" },
      }),
    (error) => error.code === "LIVE_NOT_CONFIGURED",
  );
  assert.equal(
    networkCalls,
    0,
    "Even an explicit live request in the public demo cannot invoke a model or remote API.",
  );
});

test("static review/export preserves the exact edited copy and saved artwork across reload", async () => {
  const storage = memoryStorage();
  const options = {
    staticDemo: true,
    storage,
    fetcher: async () => {
      throw new Error("Network disabled.");
    },
  };
  const client = createStudioClient(options);
  const { state } = await client.bootstrap();
  const brand = state.brands.find((item) => item.id === "northline");
  const doc = state.documents.find((item) => item.brandId === brand.id);
  const campaign = (
    await client.command({
      type: "campaign.generate",
      payload: {
        brandId: brand.id,
        mode: "demo",
        brief: { topic: doc.title, goal: "Explain documented services" },
      },
    })
  ).result.campaign;
  await assert.rejects(
    () =>
      client.command({
        type: "campaign.export",
        payload: { campaignId: campaign.id },
      }),
    (error) => error.code === "APPROVAL_REQUIRED",
  );
  const post = campaign.posts[0];
  const edited = (
    await client.command({
      type: "post.edit",
      payload: {
        campaignId: campaign.id,
        postId: post.id,
        changes: { headline: "Clearer product conversations" },
      },
    })
  ).result.post;
  await assert.rejects(
    () =>
      client.command({
        type: "post.approve",
        payload: {
          campaignId: campaign.id,
          postId: post.id,
          expectedRevision: post.revision,
          confirmed: true,
        },
      }),
    (error) => error.code === "REVIEW_CONFLICT",
  );
  assert.equal(edited.headline, "Clearer product conversations");
  const current = client.state.campaigns.find(
    (item) => item.id === campaign.id,
  );
  for (const item of current.posts)
    await client.command({
      type: "post.approve",
      payload: {
        campaignId: campaign.id,
        postId: item.id,
        expectedRevision: item.revision,
        confirmed: true,
      },
    });
  const reviewedState = structuredClone(client.state);
  const exported = (
    await client.command({
      type: "campaign.export",
      payload: { campaignId: campaign.id },
    })
  ).result.pack;
  assert.equal(exported.manifest.postingPerformed, false);
  const reviewed = reviewedState.campaigns.find(
    (item) => item.id === campaign.id,
  );
  for (const item of reviewed.posts) {
    const text = exported.files.find(
      (file) => file.path === "copy/" + item.channel + ".txt",
    );
    const visual = exported.files.find(
      (file) => file.path === "visuals/" + item.channel + ".svg",
    );
    const manifestPost = exported.manifest.posts.find(
      (post) => post.channel === item.channel,
    );
    assert.equal(text.content, formatPostCaption(item));
    assert.ok(text.content.includes(item.body));
    assert.equal(
      visual.content,
      item.visual.svg,
      "Export must use the exact artwork that was reviewed.",
    );
    assert.equal(manifestPost.width, item.visual.width);
    assert.equal(manifestPost.height, item.visual.height);
    assert.deepEqual(manifestPost.citations, item.citations);
    if (item.channel === "whatsapp")
      assert.equal(manifestPost.imageCaption, item.imageCaption);
  }
  const reopened = createStudioClient(options);
  const reloaded = await reopened.bootstrap();
  assert.deepEqual(reloaded.state, client.state);
  const again = (
    await reopened.command({
      type: "campaign.export",
      payload: { campaignId: campaign.id },
    })
  ).result.pack;
  const contentFiles = (pack) =>
    pack.files.filter((file) => file.mimeType !== "application/json");
  assert.deepEqual(contentFiles(again), contentFiles(exported));
});

test("the API adapter retains server review errors and does not substitute demo state", async (t) => {
  const app = await startApp(t);
  const client = createStudioClient({
    staticDemo: false,
    storage: memoryStorage(),
    fetcher: (resource, options) => fetch(new URL(resource, app.base), options),
  });
  const { state, health } = await client.bootstrap();
  assert.equal(client.transport, "api");
  assert.equal(health.publishing, false);
  const brand = state.brands.find((item) => item.id === "northline");
  const document = state.documents.find((item) => item.brandId === brand.id);
  const campaign = (
    await client.command({
      type: "campaign.generate",
      payload: {
        brandId: brand.id,
        mode: "demo",
        brief: {
          topic: document.title,
          goal: "Explain documented company services",
        },
      },
    })
  ).result.campaign;
  await assert.rejects(
    () =>
      client.command({
        type: "campaign.export",
        payload: { campaignId: campaign.id },
      }),
    (error) => error.code === "APPROVAL_REQUIRED" && error.status === 409,
  );
  assert.equal(client.transport, "api");
  const denied = createStudioClient({
    staticDemo: false,
    storage: memoryStorage(),
    fetcher: async () =>
      Response.json(
        { error: { code: "DENIED", message: "Access denied." } },
        { status: 401 },
      ),
  });
  await assert.rejects(
    () => denied.bootstrap(),
    (error) => error.code === "DENIED" && error.status === 401,
  );
});
