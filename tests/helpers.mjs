import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInitialState, executeCommand } from "../shared/engine.mjs";

export function session(initial = createInitialState()) {
  let state = initial;
  let sequence = 0;
  const context = {
    now: new Date().toISOString(),
    id: () => "test-" + ++sequence,
  };
  return {
    get state() {
      return state;
    },
    command(type, payload, extra = {}) {
      const outcome = executeCommand(
        state,
        { type, payload },
        { ...context, ...extra },
      );
      state = outcome.state;
      return outcome.result;
    },
  };
}

export function brandInput(name = "Luma Tools") {
  return {
    name,
    tagline: "Clear knowledge for careful teams",
    audience: "Marketing teams",
    tone: "Clear, practical and measured",
    language: "en",
    website: "https://example.test",
    cta: "Explore the documented workflow",
    colors: {
      primary: "#152B48",
      accent: "#30B6A1",
      background: "#F6F8FC",
      text: "#152B48",
    },
    bannedPhrases: ["guaranteed revenue", "guaranteed results"],
  };
}

export function fixture() {
  const studio = session();
  const brand = studio.command("brand.upsert", { brand: brandInput() }).brand;
  const document = studio.command("document.add", {
    brandId: brand.id,
    filename: "luma-product-facts.txt",
    title: "Workspace facts",
    text: "Luma Tools organizes approved company documents for marketing teams. The workspace includes 12 reusable templates. Support replies arrive within 2 business days. The workflow keeps source evidence visible during human review. No revenue growth is promised.",
  }).document;
  const otherBrand = studio.command("brand.upsert", {
    brand: brandInput("Harbor Works"),
  }).brand;
  const otherDocument = studio.command("document.add", {
    brandId: otherBrand.id,
    filename: "harbor-exclusive-facts.txt",
    title: "Harbor confidential fixture",
    text: "HARBOR_ONLY_CANARY_ZYX. Harbor Works provides 47 reusable templates for marketing teams. The Harbor exclusive plan costs 863 credits. These facts belong only to Harbor Works.",
  }).document;
  const brief = {
    topic: "Reusable templates for marketing teams",
    goal: "Explain documented workspace capabilities",
    audience: "Marketing teams",
  };
  return { studio, brand, document, otherBrand, otherDocument, brief };
}

export function generate(data, extra = {}) {
  return data.studio.command("campaign.generate", {
    brandId: data.brand.id,
    brief: data.brief,
    mode: "demo",
    ...extra,
  }).campaign;
}

export function approve(studio, campaign, post) {
  return studio.command("post.approve", {
    campaignId: campaign.id,
    postId: post.id,
    expectedRevision: post.revision,
    confirmed: true,
  }).post;
}

export function approveAll(studio, campaign) {
  campaign.posts.forEach((post) => approve(studio, campaign, post));
}

export function future() {
  return new Date(Date.now() + 86_400_000).toISOString();
}

export async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "brand-studio-test-"));
  t.after(async () => {
    if (
      path.dirname(path.resolve(directory)) !== path.resolve(tmpdir()) ||
      !path.basename(directory).startsWith("brand-studio-test-")
    )
      throw new Error("Unexpected cleanup target.");
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

export async function startApp(t, options = {}) {
  const { createApp } = await import("../server.mjs");
  const directory = await temporaryDirectory(t);
  const file = path.join(directory, "workspace.json");
  const app = await createApp({ storeFile: file, env: {}, ...options });
  await new Promise((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + app.server.address().port;
  const request = async (type, payload, extras = {}) => {
    const response = await fetch(base + "/api/command", {
      method: "POST",
      headers: { "content-type": "application/json", ...extras.headers },
      body: JSON.stringify({ type, payload }),
      ...extras,
    });
    return { response, data: await response.json() };
  };
  return { ...app, file, base, request };
}
