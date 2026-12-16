import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { request as httpRequest } from "node:http";
import { createStore } from "../lib/store.mjs";
import {
  brandInput,
  fixture,
  generate,
  approveAll,
  temporaryDirectory,
  startApp,
} from "./helpers.mjs";

async function prepareApi(app) {
  const created = await app.request("brand.upsert", { brand: brandInput() });
  assert.equal(created.response.status, 200);
  const brand = created.data.result.brand;
  const added = await app.request("document.add", {
    brandId: brand.id,
    filename: "api-facts.txt",
    title: "Verified fixture",
    text: "Luma Tools organizes approved company documents for marketing teams. The workspace includes 12 reusable templates. Human review keeps evidence visible.",
  });
  assert.equal(added.response.status, 200);
  return {
    brand,
    document: added.data.result.document,
    brief: {
      topic: "Reusable templates for marketing teams",
      goal: "Explain documented capabilities",
    },
  };
}

test("workspace survives reopening with approvals and exported content intact", async (t) => {
  const directory = await temporaryDirectory(t);
  const file = path.join(directory, "workspace.json");
  const data = fixture();
  const campaign = generate(data);
  approveAll(data.studio, campaign);
  const expected = data.studio.command("campaign.export", {
    campaignId: campaign.id,
  }).pack;
  const first = await createStore({ file, initialState: data.studio.state });
  assert.deepEqual(first.read(), data.studio.state);
  const reopened = await createStore({ file });
  assert.deepEqual(reopened.read(), first.read());
  const { executeCommand } = await import("../shared/engine.mjs");
  const actual = executeCommand(reopened.read(), {
    type: "campaign.export",
    payload: { campaignId: campaign.id },
  }).result.pack;
  const artifacts = (pack) =>
    pack.files.filter(
      (file) =>
        file.mimeType === "image/svg+xml" || file.mimeType === "text/plain",
    );
  assert.deepEqual(
    artifacts(actual),
    artifacts(expected),
    "Reopening cannot regenerate different approved copy and artwork.",
  );
});

test("corrupt storage is reported without silently replacing it", async (t) => {
  const directory = await temporaryDirectory(t);
  const file = path.join(directory, "workspace.json");
  const contents = '{"broken":';
  await writeFile(file, contents);
  await assert.rejects(
    () => createStore({ file }),
    /read|corrupt|format|JSON|valid|parse/i,
  );
  assert.equal(await readFile(file, "utf8"), contents);
});

test("HTTP rejects cross-origin commands, malformed JSON and oversized bodies", async (t) => {
  const app = await startApp(t);
  const bootstrap = await fetch(app.base + "/api/bootstrap");
  assert.equal(bootstrap.status, 200);
  assert.match(bootstrap.headers.get("content-type"), /application\/json/);
  const data = await bootstrap.json();
  assert.ok(data.state && data.health);
  const crossOrigin = await fetch(app.base + "/api/command", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://unrelated.example",
    },
    body: JSON.stringify({
      type: "brand.select",
      payload: { brandId: "none" },
    }),
  });
  assert.equal(crossOrigin.status, 403);
  const malformed = await fetch(app.base + "/api/command", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{broken",
  });
  assert.equal(malformed.status, 400);
  const wrongType = await fetch(app.base + "/api/command", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "{}",
  });
  assert.equal(wrongType.status, 415);
  // Node fetch normalizes Host; use the actual HTTP transport for a hostile Host header.
  const wrongHostStatus = await new Promise((resolve, reject) => {
    const request = httpRequest(
      app.base + "/api/bootstrap",
      { headers: { host: "unrelated.example" } },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.once("error", reject);
    request.end();
  });
  assert.equal(wrongHostStatus, 403);
  const crossSite = await fetch(app.base + "/api/bootstrap", {
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(crossSite.status, 403);
  const oversized = await fetch(app.base + "/api/command", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "document.add",
      payload: { text: "x".repeat(1_100_000) },
    }),
  });
  assert.equal(oversized.status, 413);
});

test("HTTP exposes no arbitrary filesystem paths or social publishing endpoints", async (t) => {
  const app = await startApp(t);
  for (const route of [
    "/api/../../package.json",
    "/%2e%2e%5cpackage.json",
    "/package.json",
    "/.env",
    "/agent/instructions.md",
  ]) {
    const response = await fetch(app.base + route);
    assert.ok(
      [403, 404].includes(response.status),
      route + " must not expose workspace files.",
    );
  }
  for (const type of ["social.publish", "whatsapp.send", "post.publish"]) {
    const attempt = await app.request(type, { confirmed: true });
    assert.ok(attempt.response.status >= 400);
    assert.ok(attempt.data.error?.code);
  }
});

test("API cannot skip review and live mode is disabled without explicit configuration", async (t) => {
  let liveCalls = 0;
  const app = await startApp(t, {
    liveRunner: async () => {
      liveCalls++;
      throw new Error("The paid model must never be reached by default.");
    },
  });
  const data = await prepareApi(app);
  const generated = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "demo",
  });
  assert.equal(generated.response.status, 200);
  assert.equal(liveCalls, 0);
  const campaign = generated.data.result.campaign;
  const attempt = await app.request("campaign.export", {
    campaignId: campaign.id,
  });
  assert.ok(attempt.response.status >= 400);
  const live = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "live",
  });
  assert.ok(live.response.status >= 400);
  assert.match(JSON.stringify(live.data.error), /LIVE|live|configur|disabled/);
  assert.equal(liveCalls, 0);
});

test("live stub output with foreign source identifiers fails closed", async (t) => {
  let calls = 0;
  const app = await startApp(t, {
    env: {
      ENABLE_LIVE_MODE: "true",
      AI_GATEWAY_API_KEY: "fictional-test-only",
      AI_GATEWAY_MODEL: "test/model",
      EVE_SERVER_URL: "http://127.0.0.1:4192",
    },
    liveRunner: async () => {
      calls++;
      return {
        posts: ["instagram", "facebook", "whatsapp", "linkedin"].map(
          (channel) => ({
            channel,
            hook: "Clear company knowledge",
            headline: "Reusable templates",
            body: "The workspace includes 12 reusable templates.",
            cta: "Explore the documented workflow",
            hashtags: [],
            altText: "Brand card about reusable templates",
            imageCaption:
              channel === "whatsapp"
                ? "The workspace includes 12 reusable templates."
                : "",
            citations: ["foreign-brand:document:1"],
          }),
        ),
      };
    },
  });
  const data = await prepareApi(app);
  const result = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "live",
  });
  assert.equal(calls, 1);
  assert.ok(result.response.status >= 400);
  assert.match(
    JSON.stringify(result.data.error),
    /source|citation|evidence|valid/i,
  );
  assert.match(
    JSON.stringify(result.data.error.details),
    /evidence|source|brand/i,
  );
});

test("supported live stub can return drafts but an invented number is rejected", async (t) => {
  let inventNumber = false;
  const app = await startApp(t, {
    env: {
      ENABLE_LIVE_MODE: "true",
      AI_GATEWAY_API_KEY: "fictional-test-only",
      AI_GATEWAY_MODEL: "test/model",
      EVE_SERVER_URL: "http://127.0.0.1:4192",
    },
    liveRunner: async ({ sources }) => ({
      posts: ["instagram", "facebook", "whatsapp", "linkedin"].map(
        (channel) => ({
          channel,
          hook: "Clear company knowledge",
          headline: "Reusable templates",
          body: inventNumber
            ? "The workspace includes 87 reusable templates."
            : "The workspace includes 12 reusable templates.",
          cta: "Explore the documented workflow",
          hashtags: [],
          altText: "Brand card about reusable templates",
          imageCaption:
            channel === "whatsapp"
              ? "The workspace includes 12 reusable templates."
              : "",
          citations: [sources[0].id],
        }),
      ),
    }),
  });
  const data = await prepareApi(app);
  const valid = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "live",
  });
  assert.equal(valid.response.status, 200);
  assert.equal(valid.data.result.campaign.mode, "live");
  assert.ok(
    valid.data.result.campaign.posts.every(
      (post) => post.review.status === "draft",
    ),
  );
  inventNumber = true;
  const invalid = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "live",
  });
  assert.ok(invalid.response.status >= 400);
  assert.match(JSON.stringify(invalid.data.error.details), /numeric|87/i);
  const after = await (await fetch(app.base + "/api/bootstrap")).json();
  assert.equal(
    after.state.campaigns.filter(
      (campaign) => campaign.brandId === data.brand.id,
    ).length,
    1,
    "A failed generation cannot persist a partial second campaign.",
  );
});

test("invalid structured live results are errors rather than successful demo substitutions", async (t) => {
  const app = await startApp(t, {
    env: {
      ENABLE_LIVE_MODE: "true",
      AI_GATEWAY_API_KEY: "fictional-test-only",
      AI_GATEWAY_MODEL: "test/model",
      EVE_SERVER_URL: "http://127.0.0.1:4192",
    },
    liveRunner: async () => ({ posts: "not-a-post-array" }),
  });
  const data = await prepareApi(app);
  const result = await app.request("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "live",
  });
  assert.ok(result.response.status >= 400);
  assert.ok(result.data.error?.code);
  assert.equal(result.data.result, undefined);
});
