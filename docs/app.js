import { createStudioClient } from "./api-client.mjs";
import { formatPostCaption } from "./shared/engine.mjs";
import { CHANNELS, renderVisual } from "./shared/visuals.mjs";
import { downloadSvg, downloadRaster, downloadJson } from "./export-assets.mjs";

const $ = (id) => document.getElementById(id);
const client = createStudioClient();
const CHANNEL_ORDER = ["instagram", "facebook", "whatsapp", "linkedin"];
const GLYPHS = { instagram: "◎", facebook: "f", whatsapp: "◉", linkedin: "in" };
const VIEW = {
  studio: [
    "Content studio",
    "Turn your company knowledge into content worth sharing.",
  ],
  brands: ["Brand kit", "The identity behind every story you share."],
  knowledge: [
    "Company knowledge",
    "Ground every idea in the facts that make your company yours.",
  ],
  library: [
    "Content library",
    "Your company stories, organized and ready for a thoughtful review.",
  ],
  plan: ["Editorial plan", "Give approved content a place in your calendar."],
};
const BRIEFS = {
  lume: [
    "Assinatura de cafés e sugestões de preparo",
    "Apresente os cafés de origem e a assinatura da marca. Compartilhe sugestões de preparo e convide as pessoas a descobrir o catálogo.",
  ],
  forma: [
    "Renovar a casa com os móveis que você já possui",
    "Apresente a consultoria de interiores e as possibilidades de reorganizar espaços com os móveis que a pessoa já possui.",
  ],
  northline: [
    "Product discovery and practical next steps",
    "Introduce the product discovery sessions and the practical next-step brief for software product teams.",
  ],
};
let state,
  health,
  activeCampaignId = null,
  activeChannel = "instagram",
  currentView = "studio",
  busy = false,
  dirty = false,
  editorPostId = null,
  editingBrandId = null,
  previewUrl,
  toastTimer;

function node(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = String(text);
  return e;
}
function button(text, className, action) {
  const e = node("button", className, text);
  e.type = "button";
  e.addEventListener("click", action);
  return e;
}
function currentBrand() {
  return state?.brands.find((b) => b.id === state.activeBrandId);
}
function currentCampaign() {
  return state?.campaigns.find(
    (c) => c.id === activeCampaignId && c.brandId === state.activeBrandId,
  );
}
function currentPost() {
  const c = currentCampaign();
  return c?.posts.find((p) => p.channel === activeChannel) || c?.posts[0];
}
function selectedCampaigns() {
  return (
    state?.campaigns.filter((c) => c.brandId === state.activeBrandId) || []
  );
}
function brandDocuments() {
  return (
    state?.documents.filter((d) => d.brandId === state.activeBrandId) || []
  );
}
function isReviewed(campaign, post) {
  return Boolean(
    campaign &&
    post &&
    campaign.brandRevision === currentBrand()?.revision &&
    post.review?.status === "approved" &&
    post.review.approvedRevision === post.revision &&
    post.validation?.valid,
  );
}
function packReviewed() {
  const c = currentCampaign();
  return Boolean(
    c && c.posts.length && c.posts.every((p) => isReviewed(c, p)) && !dirty,
  );
}
function notify(message, error = false) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").classList.toggle("error", error);
  $("toast").hidden = false;
  toastTimer = setTimeout(
    () => {
      $("toast").hidden = true;
    },
    error ? 8500 : 4300,
  );
}
function errorText(error) {
  const details = Array.isArray(error.details) ? error.details.join(" ") : "";
  return [
    error.message || "The workspace could not complete that action.",
    details,
  ]
    .filter(Boolean)
    .join(" ");
}
async function command(type, payload) {
  const response = await client.command({ type, payload });
  state = response.state;
  return response.result;
}
async function perform(action, success) {
  if (busy) return;
  busy = true;
  $("main")?.setAttribute("aria-busy", "true");
  renderControls();
  try {
    const result = await action();
    renderAll();
    if (success) notify(success);
    return result;
  } catch (error) {
    notify(errorText(error), true);
  } finally {
    busy = false;
    $("main")?.removeAttribute("aria-busy");
    renderControls();
  }
}
function preventUnsaved() {
  if (!dirty) return false;
  notify("Save your caption edits before switching content.", true);
  return true;
}
function openDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}
function closeDialog(id) {
  $(id).close();
}
function hex(value, fallback = "#7960ba") {
  return /^#[\da-f]{6}$/i.test(value || "") ? value : fallback;
}
function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");
}
function displayDate(value, options = {}) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    ...options,
  }).format(new Date(value));
}
function localDateInput(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function field(id, label, kind = "input", max = 1000) {
  const wrap = node("div", "copy-field");
  const l = node("label", "field-label", label);
  l.htmlFor = id;
  const input = node(kind, "copy-detail-input");
  input.id = id;
  input.maxLength = max;
  if (kind === "textarea") input.rows = 2;
  wrap.append(l, input);
  return wrap;
}
function setupEditor() {
  document.querySelector('label[for="caption-editor"]').textContent =
    "Caption body";
  const details = node("details", "copy-parts");
  details.append(
    node("summary", "", "Headline, opening line & finishing details"),
  );
  details.append(
    field("post-headline", "Visual headline", "input", 120),
    field("post-hook", "Opening line", "input", 200),
    field("post-cta", "Call to action", "input", 56),
    field("post-hashtags", "Hashtags · up to eight", "input", 400),
    field("post-alt-text", "Visual description", "textarea", 1000),
  );
  $("caption-editor").insertAdjacentElement("afterend", details);
  const wa = node("div", "whatsapp-caption-field");
  wa.id = "whatsapp-caption-field";
  wa.hidden = true;
  wa.append(
    field(
      "whatsapp-image-caption",
      "Separate WhatsApp image caption",
      "textarea",
      1024,
    ),
    node(
      "p",
      "field-help",
      "Optional media caption: 1,024 characters maximum. Direct-message text is shown separately below.",
    ),
  );
  details.insertAdjacentElement("afterend", wa);
  const final = node("details", "final-copy");
  final.open = true;
  const finalLabel = node("summary", "", "Final channel copy");
  finalLabel.id = "final-copy-label";
  final.append(finalLabel);
  const finalText = node("pre", "final-copy-text");
  finalText.id = "final-copy-text";
  final.append(finalText);
  wa.insertAdjacentElement("afterend", final);
  for (const id of [
    "caption-editor",
    "post-headline",
    "post-hook",
    "post-cta",
    "post-hashtags",
    "post-alt-text",
    "whatsapp-image-caption",
  ])
    $(id).addEventListener("input", markDirty);
  const jpeg = button("↓ JPEG visual", "text-button", () =>
    exportVisual("jpeg"),
  );
  jpeg.id = "download-jpeg-button";
  jpeg.disabled = true;
  $("download-png-button").insertAdjacentElement("afterend", jpeg);
  document.querySelector(".channel-fieldset legend").textContent =
    "Included in every pack";
  const chips = document.querySelector(".channel-checkboxes");
  chips.replaceChildren(
    ...CHANNEL_ORDER.map((channel) => {
      const chip = node("span", "channel-chip");
      chip.append(
        node("span", `channel-glyph ${channel}`, GLYPHS[channel]),
        node("span", "", CHANNELS[channel].label),
      );
      return chip;
    }),
  );
  const tagline = field("brand-tagline", "Brand tagline", "input", 120);
  $("brand-tone")
    .closest("form")
    .querySelector('label[for="brand-tone"]')
    .insertAdjacentElement("beforebegin", tagline);
  const newBrand = button("+ Create a brand", "button secondary", () =>
    editBrand(true),
  );
  newBrand.id = "new-brand-button";
  $("brand-settings-button").insertAdjacentElement("beforebegin", newBrand);
  $("brand-name").maxLength = 70;
  $("brand-tone").maxLength = 240;
  $("brand-audience").maxLength = 400;
  $("brand-website").maxLength = 240;
  $("brand-website").required = true;
  $("brand-cta").maxLength = 56;
  $("document-title").maxLength = 120;
  $("document-body").maxLength = 50000;
  $("campaign-name").value = BRIEFS.lume[0];
  $("campaign-brief").value = BRIEFS.lume[1];
}
function editValues() {
  return {
    hook: $("post-hook").value,
    headline: $("post-headline").value,
    body: $("caption-editor").value,
    cta: $("post-cta").value,
    hashtags: $("post-hashtags")
      .value.split(/[\s,]+/)
      .filter(Boolean),
    altText: $("post-alt-text").value,
    ...(currentPost()?.channel === "whatsapp"
      ? { imageCaption: $("whatsapp-image-caption").value }
      : {}),
  };
}
function displayedPost() {
  const post = currentPost();
  return post
    ? dirty && editorPostId === post.id
      ? { ...post, ...editValues() }
      : post
    : undefined;
}
function markDirty() {
  if (!currentPost()) return;
  dirty = true;
  $("review-confirmation").checked = false;
  $("save-state").textContent = "Unsaved caption changes";
  $("save-state").classList.add("dirty-note");
  renderCopyPreview();
  renderControls();
}
function renderCopyPreview() {
  const post = displayedPost();
  if (!post) {
    $("final-copy-text").textContent = "";
    $("caption-count").textContent = "0 characters";
    $("whatsapp-caption-field").hidden = true;
    return;
  }
  const caption = formatPostCaption(post);
  $("final-copy-text").textContent = caption;
  const preset = CHANNELS[post.channel];
  $("caption-count").textContent =
    `${caption.length.toLocaleString("en")} / ${preset.maxChars.toLocaleString("en")}`;
  $("caption-count").classList.toggle(
    "dirty-note",
    caption.length > preset.maxChars,
  );
  $("whatsapp-caption-field").hidden = post.channel !== "whatsapp";
  $("final-copy-label").textContent =
    post.channel === "whatsapp"
      ? "WhatsApp direct-message text body"
      : "Final channel copy";
  if (post.channel === "whatsapp")
    $("whatsapp-caption-field").querySelector(".field-help").textContent =
      `${(post.imageCaption?.length || 0).toLocaleString("en")} / 1,024 characters · separate media caption. Direct-message text is shown below.`;
  if (dirty) renderCanvas(post);
}
function renderCanvas(post = displayedPost()) {
  const brand = currentBrand();
  if (!brand) return;
  const selected = post || {
    channel: activeChannel,
    headline: brand.tagline,
    cta: brand.cta,
    altText: `${brand.name} brand preview.`,
  };
  const brandVersion = currentCampaign()?.brandSnapshot || brand;
  const visual =
    post && !dirty && post.visual?.svg
      ? post.visual
      : renderVisual(brandVersion, selected);
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(
    new Blob([visual.svg], { type: "image/svg+xml" }),
  );
  const image = node("img");
  image.src = previewUrl;
  image.alt = selected.altText || `${brand.name} brand creative`;
  image.width = visual.width;
  image.height = visual.height;
  $("visual-canvas").replaceChildren(image);
  $("visual-canvas").style.aspectRatio = `${visual.width} / ${visual.height}`;
  $("visual-context").textContent =
    `${brandVersion.name.toUpperCase()} · ${selected.channel === "whatsapp" ? "DIRECT MESSAGE" : CHANNELS[selected.channel].label.toUpperCase() + " PREVIEW"}`;
  $("visual-format").textContent = `${visual.width} × ${visual.height}`;
  $("visual-caption").textContent =
    selected.channel === "whatsapp"
      ? "Direct-message concept · not a public feed"
      : "Brand creative · no account connected";
  $("post-status").textContent = dirty
    ? "Unsaved edits"
    : post?.plannedAt
      ? "Planned"
      : post?.review?.status === "approved"
        ? "Approved"
        : post
          ? "Draft"
          : "Brand preview";
  $("post-status").className =
    "draft-status" +
    (post?.plannedAt
      ? " planned"
      : post?.review?.status === "approved"
        ? " approved"
        : "");
}

function renderContext() {
  const brand = currentBrand();
  if (!brand) return;
  const select = $("brand-select");
  select.replaceChildren(
    ...state.brands.map((b) => {
      const option = node("option", "", b.name);
      option.value = b.id;
      option.selected = b.id === brand.id;
      return option;
    }),
  );
  $("active-brand-mark").textContent = initials(brand.name);
  $("active-brand-mark").style.background = hex(brand.colors.accent);
  $("active-brand-mark").style.color = hex(brand.colors.text);
  $("brand-tone-tag").textContent = brand.tone;
  $("document-count").textContent =
    `${brandDocuments().length} company sources`;
  $("active-palette").replaceChildren(
    ...Object.values(brand.colors).map((color) => {
      const swatch = node("span");
      swatch.style.background = hex(color);
      swatch.title = color;
      return swatch;
    }),
  );
  $("library-count").textContent = selectedCampaigns().length;
  $("plan-count").textContent = selectedCampaigns().reduce(
    (n, c) => n + c.posts.filter((p) => p.plannedAt).length,
    0,
  );
  $("transport-label").textContent =
    client.transport === "api"
      ? `Local workspace · ${currentCampaign()?.mode === "live" ? "live AI pack" : "template demo"}`
      : "Browser demo · template mode";
  const live = Boolean(
    health?.live?.enabled &&
    health?.live?.configured &&
    client.transport === "api",
  );
  const option = $("generation-mode").querySelector('option[value="live"]');
  option.disabled = !live;
  option.textContent = live
    ? "Live AI · configured"
    : "Live AI · not configured";
  if (!live) $("generation-mode").value = "template";
  if (!dirty) {
    $("save-state").textContent =
      client.transport === "api"
        ? "Changes saved to local workspace"
        : client.storageAvailable
          ? "Changes saved on this device"
          : "Session only · browser storage unavailable";
    $("save-state").classList.remove("dirty-note");
  }
}
function renderTabs() {
  const campaign = currentCampaign();
  const channels = campaign
    ? campaign.posts.map((p) => p.channel)
    : CHANNEL_ORDER;
  if (!channels.includes(activeChannel)) activeChannel = channels[0];
  $("channel-tabs").replaceChildren(
    ...CHANNEL_ORDER.filter((c) => channels.includes(c)).map((channel) => {
      const tab = button("", "channel-tab", () => {
        if (channel === activeChannel || preventUnsaved()) return;
        activeChannel = channel;
        editorPostId = null;
        $("review-confirmation").checked = false;
        renderStudio();
      });
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(channel === activeChannel));
      tab.tabIndex = channel === activeChannel ? 0 : -1;
      tab.append(
        node("span", `channel-glyph ${channel}`, GLYPHS[channel]),
        node("span", "", CHANNELS[channel].label),
      );
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const tabs = [...$("channel-tabs").children];
        tabs[
          (tabs.indexOf(tab) +
            (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
            tabs.length
        ].click();
        $("channel-tabs").querySelector('[aria-selected="true"]').focus();
      });
      return tab;
    }),
  );
  $("pack-label").textContent = campaign
    ? `${campaign.posts.filter((p) => isReviewed(campaign, p)).length} / ${campaign.posts.length} REVIEWED`
    : "BRAND PREVIEW";
}
function renderEditor() {
  const post = currentPost();
  const reset = !dirty || editorPostId !== post?.id;
  if (reset) {
    dirty = false;
    editorPostId = post?.id || null;
    for (const [id, value] of Object.entries({
      "caption-editor": post?.body || "",
      "post-headline": post?.headline || "",
      "post-hook": post?.hook || "",
      "post-cta": post?.cta || "",
      "post-hashtags": post?.hashtags?.join(" ") || "",
      "post-alt-text": post?.altText || "",
      "whatsapp-image-caption": post?.imageCaption || "",
    }))
      $(id).value = value;
  }
  const validation = post?.validation;
  const checks = [];
  if (post) {
    checks.push(
      [
        Boolean(post.citations?.length),
        `${post.citations.length} linked company source${post.citations.length === 1 ? "" : "s"}`,
      ],
      [
        validation.charCount <= validation.maxChars,
        `${validation.charCount.toLocaleString("en")} characters · ${CHANNELS[post.channel].limitLabel.toLowerCase()}`,
      ],
      [
        validation.contrastRatio >= 4.5,
        `Visual text contrast ${validation.contrastRatio}:1`,
      ],
      [
        currentCampaign()?.brandRevision === currentBrand()?.revision,
        "Current company identity",
      ],
    );
    if (post.channel === "whatsapp")
      checks.push([
        (post.imageCaption?.length || 0) <= 1024,
        `Image caption ${(post.imageCaption?.length || 0).toLocaleString("en")} / 1,024 characters`,
      ]);
    for (const error of validation.errors || []) checks.push([false, error]);
  }
  $("quality-checks").replaceChildren(
    ...(checks.length
      ? checks.map(([passed, label]) => {
          const li = node("li");
          li.append(
            node(
              "span",
              "check-mark" + (passed ? "" : " warning"),
              passed ? "✓" : "!",
            ),
            node("span", "", label),
          );
          return li;
        })
      : [node("li", "empty-line", "Checks appear after generation.")]),
  );
  const sources =
    currentCampaign()?.sources.filter((s) => post?.citations.includes(s.id)) ||
    [];
  $("source-number").textContent = sources.length;
  $("source-list").replaceChildren(
    ...(sources.length
      ? sources.map((source) => {
          const card = button("", "source-card", () => showSource(source));
          const content = node("span");
          content.append(
            node("strong", "", source.title),
            node(
              "small",
              "",
              `${source.filename} · lines ${source.lineStart}–${source.lineEnd}`,
            ),
          );
          card.append(
            node("span", "source-icon", "▤"),
            content,
            node("span", "source-arrow", "↗"),
          );
          return card;
        })
      : [
          node(
            "p",
            "empty-note",
            "Retrieved passages will appear here, linked to your company documents.",
          ),
        ]),
  );
  $("caption-help").textContent = dirty
    ? "Save edits to rerun brand checks and review."
    : post?.review?.status === "approved"
      ? `Exact revision ${post.revision} approved.`
      : post
        ? "Draft text · human review required."
        : "Generate a content pack to start.";
  renderCopyPreview();
}
function renderControls() {
  const c = currentCampaign(),
    p = currentPost(),
    reviewed = isReviewed(c, p),
    all = packReviewed(),
    stale = c && c.brandRevision !== currentBrand()?.revision;
  $("generate-button").disabled = busy || !state;
  $("generate-button").textContent = busy
    ? "Working with your brand…"
    : "✦ Generate content pack →";
  $("save-caption-button").disabled = busy || !p || !dirty;
  $("copy-caption-button").disabled = !p || busy;
  for (const id of [
    "caption-editor",
    "post-hook",
    "post-headline",
    "post-cta",
    "post-hashtags",
    "post-alt-text",
    "whatsapp-image-caption",
  ])
    $(id).disabled = busy || !p;
  $("review-confirmation").disabled =
    busy || !p || dirty || reviewed || stale || !p?.validation?.valid;
  $("approve-post-button").disabled =
    busy ||
    !p ||
    dirty ||
    reviewed ||
    stale ||
    !p?.validation?.valid ||
    !$("review-confirmation").checked;
  $("approve-post-button").textContent = reviewed
    ? `✓ Approved · revision ${p.revision}`
    : stale
      ? "Regenerate for updated brand"
      : "✓ Approve this post";
  $("approve-post-button").classList.toggle("approved", reviewed);
  $("plan-post-button").disabled = busy || dirty || !reviewed;
  $("export-pack-button").disabled = busy || !all;
  $("export-pack-button").title = all
    ? "Download captions, visuals and source metadata in one reviewed JSON pack."
    : "Approve every current channel post and visual before exporting.";
  for (const id of [
    "download-svg-button",
    "download-png-button",
    "download-jpeg-button",
  ]) {
    $(id).disabled = busy || !all;
    $(id).title = all
      ? "Download this reviewed channel visual."
      : "Review all channel posts before exporting visuals.";
  }
  $("generation-note").textContent =
    $("generation-mode").value === "live"
      ? "Live generation uses the configured model service. Review the resulting copy and evidence."
      : "Template demo uses your brand and retrieved sources. No model or social account is called.";
}
function renderStudio() {
  renderTabs();
  renderEditor();
  renderCanvas();
  renderControls();
}
function renderAll() {
  if (!state) return;
  renderContext();
  renderStudio();
  if (currentView === "brands") renderBrandCards();
  if (currentView === "knowledge") renderDocuments();
  if (currentView === "library") renderLibrary();
  if (currentView === "plan") renderPlan();
}
function showView(view) {
  currentView = view;
  for (const key of Object.keys(VIEW)) $(`view-${key}`).hidden = key !== view;
  for (const item of document.querySelectorAll("[data-view]")) {
    item.classList.toggle("active", item.dataset.view === view);
    if (item.dataset.view === view) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  $("page-title").replaceChildren(
    document.createTextNode(VIEW[view][0]),
    node("span", "heading-dot", "."),
  );
  $("page-subtitle").textContent = VIEW[view][1];
  $("view-breadcrumb").textContent = VIEW[view][0];
  renderAll();
}
function setBrief(brand = currentBrand()) {
  const value = BRIEFS[brand.id] || [brand.tagline, brand.audience];
  $("campaign-name").value = value[0];
  $("campaign-brief").value = value[1];
  $("content-language").value = brand.language;
}
async function switchBrand(id) {
  if (preventUnsaved()) {
    $("brand-select").value = state.activeBrandId;
    return;
  }
  await perform(async () => {
    await command("brand.select", { brandId: id });
    activeCampaignId = selectedCampaigns()[0]?.id || null;
    activeChannel = "instagram";
    editorPostId = null;
    $("review-confirmation").checked = false;
    setBrief();
  }, "Brand workspace switched. Knowledge stays scoped to this company.");
}
function editBrand(create = false) {
  const active = currentBrand();
  if (!active) return;
  editingBrandId = create ? null : active.id;
  const brand = create
    ? {
        name: "",
        tagline: "",
        tone: "",
        audience: "",
        website: "https://your-brand.example",
        cta: "",
        colors: {
          primary: "#7960BA",
          accent: "#E6C99B",
          background: "#F8F3EA",
          text: "#292430",
        },
      }
    : active;
  $("brand-dialog").querySelector("h2").textContent = create
    ? "Create a company brand"
    : "Your brand kit";
  for (const [id, value] of Object.entries({
    "brand-name": brand.name,
    "brand-tagline": brand.tagline,
    "brand-tone": brand.tone,
    "brand-audience": brand.audience,
    "brand-website": brand.website,
    "brand-cta": brand.cta,
    "brand-primary": brand.colors.primary,
    "brand-secondary": brand.colors.accent,
    "brand-background": brand.colors.background,
    "brand-text": brand.colors.text,
  }))
    $(id).value = value;
  updateColorCodes();
  openDialog("brand-dialog");
}
function updateColorCodes() {
  for (const [input, output] of [
    ["brand-primary", "primary-code"],
    ["brand-secondary", "secondary-code"],
    ["brand-background", "background-code"],
    ["brand-text", "text-code"],
  ])
    $(output).textContent = $(input).value.toUpperCase();
}
function renderBrandCards() {
  $("brand-cards").replaceChildren(
    ...state.brands.map((brand) => {
      const card = node(
        "article",
        "brand-card" + (brand.id === state.activeBrandId ? " active" : ""),
      );
      const mark = node("span", "brand-avatar", initials(brand.name));
      mark.style.background = hex(brand.colors.accent);
      mark.style.color = hex(brand.colors.text);
      card.append(
        mark,
        node("h2", "", brand.name),
        node("p", "", brand.tagline),
      );
      const dl = node("dl");
      for (const [label, value] of [
        ["Voice", brand.tone],
        ["Audience", brand.audience],
        ["CTA", brand.cta],
      ])
        dl.append(node("dt", "", label), node("dd", "", value));
      card.append(dl);
      const palette = node("div", "palette-dots");
      for (const color of Object.values(brand.colors)) {
        const swatch = node("span");
        swatch.style.background = hex(color);
        swatch.title = color;
        palette.append(swatch);
      }
      card.append(palette);
      card.append(
        button(
          brand.id === state.activeBrandId
            ? "Edit this brand"
            : "Switch to this brand",
          "button secondary",
          () =>
            brand.id === state.activeBrandId
              ? editBrand()
              : switchBrand(brand.id),
        ),
      );
      return card;
    }),
  );
}
function showSource(source) {
  $("source-dialog-title").textContent = source.title;
  $("source-dialog-meta").textContent =
    `${source.filename} · ${source.section || "Company knowledge"} · lines ${source.lineStart}–${source.lineEnd}`;
  $("source-dialog-body").textContent = source.text;
  const document = state.documents.find(
    (d) => d.id === source.documentId && d.brandId === currentBrand().id,
  );
  if (document)
    $("source-dialog-meta").append(
      button(
        "Open complete company document ↗",
        "text-button source-document-link",
        () => showDocument(document),
      ),
    );
  openDialog("source-dialog");
}
function showDocument(document) {
  $("source-dialog-title").textContent = document.title;
  $("source-dialog-meta").textContent =
    `${document.filename} · ${currentBrand().name} · company document`;
  $("source-dialog-body").textContent = document.text;
  openDialog("source-dialog");
}
function renderDocuments() {
  $("knowledge-brand-label").textContent = currentBrand().name;
  $("document-list").replaceChildren(
    ...brandDocuments().map((document) => {
      const card = node("article", "document-card");
      const content = node("div");
      content.append(
        node("h3", "", document.title),
        node(
          "p",
          "",
          document.text.replace(/[#\n]+/g, " ").slice(0, 180) +
            (document.text.length > 180 ? "…" : ""),
        ),
        node(
          "small",
          "",
          `${document.filename} · ${document.text.length.toLocaleString("en")} characters · brand-scoped`,
        ),
      );
      card.append(
        node("span", "source-icon", "▤"),
        content,
        button("Read source ↗", "text-button", () => showDocument(document)),
      );
      return card;
    }),
  );
  if (!brandDocuments().length)
    $("document-list").append(
      emptyState(
        "Give your brand a source of truth.",
        "Add a document to ground your first content pack.",
      ),
    );
}
function emptyState(title, copy) {
  const e = node("div", "empty-state");
  e.append(node("strong", "", title), node("p", "", copy));
  return e;
}
function openCampaign(campaign) {
  if (preventUnsaved()) return;
  activeCampaignId = campaign.id;
  activeChannel = "instagram";
  editorPostId = null;
  $("review-confirmation").checked = false;
  $("campaign-name").value = campaign.brief.topic;
  $("campaign-brief").value = campaign.brief.notes || campaign.brief.goal;
  showView("studio");
}
function renderLibrary() {
  const campaigns = selectedCampaigns();
  $("library-grid").replaceChildren(
    ...campaigns.map((campaign) => {
      const card = node("article", "library-card");
      const swatch = node("div", "library-swatch", campaign.brief.topic);
      swatch.style.background = hex(campaign.brandSnapshot.colors.background);
      swatch.style.color = hex(campaign.brandSnapshot.colors.text);
      const meta = node("div", "library-meta");
      meta.append(
        node("span", "", `${campaign.posts.length} channel posts`),
        node(
          "span",
          "",
          `${campaign.posts.filter((p) => isReviewed(campaign, p)).length} reviewed`,
        ),
      );
      card.append(
        swatch,
        node("h2", "", campaign.brief.topic),
        node(
          "p",
          "",
          `${campaign.brandSnapshot.name} · ${displayDate(campaign.createdAt)} · ${campaign.mode === "demo" ? "Template demo" : "Live AI"}`,
        ),
        meta,
      );
      if (campaign.brandRevision !== currentBrand().revision)
        card.append(
          node(
            "p",
            "warning-note",
            "Brand identity changed. Regenerate before review or export.",
          ),
        );
      card.append(
        button("Open content pack →", "button secondary", () =>
          openCampaign(campaign),
        ),
      );
      return card;
    }),
  );
  if (!campaigns.length)
    $("library-grid").append(
      emptyState(
        "Your next story starts here.",
        "Generate a content pack to fill your library with brand-aware drafts.",
      ),
    );
}
function renderPlan() {
  const rows = selectedCampaigns()
    .flatMap((campaign) =>
      campaign.posts
        .filter((post) => post.plannedAt)
        .map((post) => ({ campaign, post })),
    )
    .sort((a, b) => a.post.plannedAt.localeCompare(b.post.plannedAt));
  $("editorial-list").replaceChildren(
    ...rows.map(({ campaign, post }) => {
      const row = node("article", "plan-item"),
        date = node(
          "div",
          "plan-date",
          displayDate(post.plannedAt, { month: "short", day: undefined }),
        );
      date.prepend(node("strong", "", new Date(post.plannedAt).getDate()));
      const content = node("div");
      content.append(
        node("h3", "", post.headline),
        node(
          "p",
          "",
          `${CHANNELS[post.channel].label} · ${displayDate(post.plannedAt, { hour: "2-digit", minute: "2-digit" })} · Planned, not published`,
        ),
      );
      row.append(
        date,
        content,
        button("Review content ↗", "button secondary", () => {
          openCampaign(campaign);
          activeChannel = post.channel;
          editorPostId = null;
          renderStudio();
        }),
      );
      return row;
    }),
  );
  if (!rows.length)
    $("editorial-list").append(
      emptyState(
        "Make room for good stories.",
        "Approve a channel post, choose a future date and add it to your editorial plan.",
      ),
    );
}

async function exportPack() {
  await perform(async () => {
    const result = await command("campaign.export", {
      campaignId: currentCampaign().id,
    });
    downloadJson(
      result.pack,
      `${currentBrand().name}-${currentCampaign().brief.topic}-reviewed-pack`,
    );
  }, "Reviewed pack downloaded with captions, SVG masters and source metadata.");
}
async function exportVisual(format) {
  await perform(async () => {
    const campaign = currentCampaign(),
      post = currentPost();
    const result = await command("campaign.export", {
      campaignId: campaign.id,
    });
    const file = result.pack.files.find(
      (f) => f.path === `visuals/${post.channel}.svg`,
    );
    if (!file)
      throw new Error("The reviewed pack does not contain this visual.");
    const name = `${currentBrand().name}-${post.channel}`;
    if (format === "svg") downloadSvg(file.content, name);
    else await downloadRaster(file.content, name, format);
  }, `${format.toUpperCase()} visual downloaded. Check your platform's upload requirements before publishing manually.`);
}

setupEditor();
for (const item of document.querySelectorAll("[data-view]"))
  item.addEventListener("click", () => showView(item.dataset.view));
for (const item of document.querySelectorAll("[data-close-dialog]"))
  item.addEventListener("click", () => closeDialog(item.dataset.closeDialog));
for (const dialog of document.querySelectorAll("dialog"))
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        dialog.close();
    }
  });
$("help-button").addEventListener("click", () => openDialog("help-dialog"));
$("edit-brand-button").addEventListener("click", () => editBrand());
$("brand-settings-button").addEventListener("click", () => editBrand());
$("brand-select").addEventListener("change", (event) =>
  switchBrand(event.target.value),
);
$("view-knowledge-button").addEventListener("click", () =>
  showView("knowledge"),
);
$("new-campaign-button").addEventListener("click", () => {
  if (preventUnsaved()) return;
  activeCampaignId = null;
  editorPostId = null;
  activeChannel = "instagram";
  setBrief();
  showView("studio");
  $("campaign-name").focus();
});
$("generation-mode").addEventListener("change", renderControls);
$("review-confirmation").addEventListener("change", renderControls);
for (const id of [
  "brand-primary",
  "brand-secondary",
  "brand-background",
  "brand-text",
])
  $(id).addEventListener("input", updateColorCodes);
$("brief-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (preventUnsaved()) return;
  perform(
    async () => {
      let brand = currentBrand();
      if ($("content-language").value !== brand.language) {
        await command("brand.upsert", {
          brand: { ...brand, language: $("content-language").value },
        });
        brand = currentBrand();
      }
      const goalKey = $("campaign-goal").value;
      const goals =
        brand.language === "pt-BR"
          ? {
              awareness: "Apresentar a marca e despertar interesse",
              engagement: "Iniciar uma conversa com o público",
              conversion: "Convidar para uma próxima ação",
              education: "Compartilhar conhecimento útil",
            }
          : {
              awareness: "Introduce the brand and build awareness",
              engagement: "Start a conversation with the audience",
              conversion: "Invite a practical next action",
              education: "Share useful knowledge",
            };
      const result = await command("campaign.generate", {
        brandId: brand.id,
        mode: $("generation-mode").value === "live" ? "live" : "demo",
        brief: {
          topic: $("campaign-name").value,
          notes: $("campaign-brief").value,
          goal: goals[goalKey],
          audience: brand.audience,
        },
      });
      activeCampaignId = result.campaign.id;
      activeChannel = "instagram";
      dirty = false;
      editorPostId = null;
      $("review-confirmation").checked = false;
    },
    $("generation-mode").value === "live"
      ? "Live content pack created. Review each channel and its evidence."
      : "Four channel drafts created from your brand and company sources. No model was called.",
  );
});
$("save-caption-button").addEventListener("click", () =>
  perform(async () => {
    const c = currentCampaign(),
      p = currentPost();
    await command("post.edit", {
      campaignId: c.id,
      postId: p.id,
      changes: editValues(),
    });
    dirty = false;
    editorPostId = null;
    $("review-confirmation").checked = false;
  }, "Caption saved. Previous approval was cleared; review the current copy and visual."),
);
$("approve-post-button").addEventListener("click", () =>
  perform(async () => {
    const c = currentCampaign(),
      p = currentPost();
    await command("post.approve", {
      campaignId: c.id,
      postId: p.id,
      expectedRevision: p.revision,
      confirmed: $("review-confirmation").checked,
    });
    $("review-confirmation").checked = false;
  }, "This exact caption, visual and source revision is approved."),
);
$("plan-post-button").addEventListener("click", () =>
  perform(async () => {
    if (!$("plan-date").value)
      throw new Error("Choose a future planning date and time.");
    const c = currentCampaign(),
      p = currentPost();
    await command("post.plan", {
      campaignId: c.id,
      postId: p.id,
      plannedAt: new Date($("plan-date").value).toISOString(),
    });
  }, "Added to your editorial plan. No post was published or scheduled with a social platform."),
);
$("copy-caption-button").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(formatPostCaption(displayedPost()));
    notify("Caption copied. Publish manually after your final review.");
  } catch {
    notify(
      "Clipboard access is unavailable. Select and copy the final channel text below.",
      true,
    );
  }
});
$("export-pack-button").addEventListener("click", exportPack);
$("download-svg-button").addEventListener("click", () => exportVisual("svg"));
$("download-png-button").addEventListener("click", () => exportVisual("png"));
$("brand-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (preventUnsaved()) return;
  const isNew = !editingBrandId;
  perform(
    async () => {
      const brand = editingBrandId
        ? state.brands.find((b) => b.id === editingBrandId)
        : { language: $("content-language").value, bannedPhrases: [] };
      await command("brand.upsert", {
        brand: {
          ...brand,
          name: $("brand-name").value,
          tagline: $("brand-tagline").value,
          tone: $("brand-tone").value,
          audience: $("brand-audience").value,
          website: $("brand-website").value,
          cta: $("brand-cta").value,
          colors: {
            primary: $("brand-primary").value,
            accent: $("brand-secondary").value,
            background: $("brand-background").value,
            text: $("brand-text").value,
          },
        },
      });
      editorPostId = null;
      if (isNew) {
        activeCampaignId = null;
        setBrief();
        showView("knowledge");
      }
      closeDialog("brand-dialog");
    },
    isNew
      ? "Brand created. Add company documents to ground its first content pack."
      : "Brand kit saved. Existing content needs regeneration before approval or export.",
  );
});
$("document-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 200000)
      throw new Error("Choose a TXT or Markdown file under 200 KB.");
    const text = await file.text();
    if (text.length > 50000)
      throw new Error("Company documents are limited to 50,000 characters.");
    $("document-body").value = text;
    if (!$("document-title").value)
      $("document-title").value = file.name
        .replace(/\.(txt|md)$/i, "")
        .slice(0, 120);
  } catch (error) {
    event.target.value = "";
    notify(error.message, true);
  }
});
$("document-form").addEventListener("submit", (event) => {
  event.preventDefault();
  perform(async () => {
    const title = $("document-title").value.trim();
    const filename =
      $("document-file").files?.[0]?.name ||
      `${
        title
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-zA-Z0-9]+/g, "-")
          .slice(0, 100) || "company-notes"
      }.md`;
    await command("document.add", {
      brandId: currentBrand().id,
      filename,
      title,
      text: $("document-body").value,
    });
    $("document-form").reset();
  }, "Company knowledge added to this brand only.");
});
$("plan-date").value = localDateInput(Date.now() + 86400000);
$("plan-date").min = localDateInput(Date.now() + 60000);
window.addEventListener("beforeunload", (event) => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = "";
  }
});

try {
  const initial = await client.bootstrap();
  state = initial.state;
  health = initial.health;
  activeCampaignId = selectedCampaigns()[0]?.id || null;
  setBrief();
  renderAll();
  $("workspace-loading").hidden = true;
} catch (error) {
  $("workspace-loading").replaceChildren(
    node("p", "", errorText(error)),
    button("Try loading again", "button secondary", () => location.reload()),
  );
  notify(errorText(error), true);
}
