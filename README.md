# Brand Content Studio

A brand-grounded marketing workspace for creating, reviewing and preparing content for Instagram, Facebook, WhatsApp and LinkedIn. Built by [Thierry de Matos Azevedo](https://github.com/ThierryDev499).

[Open the interactive demo](https://thierrydev499.github.io/brand-content-studio/) · [Explore the portfolio](https://thierrydev499.github.io/Portifolio/)

The workspace combines a company's visual identity, tone of voice and source documents with channel-specific content previews. Each content pack keeps its brand context, source evidence, editable copy and review state together.

![Brand Content Studio running locally with a fictional coffee brand, reviewed content and its branded visual](media/workspace.jpg)

## Run locally

Requires **Node.js 24 or newer**.

```sh
npm ci
npm start
```

Open **http://127.0.0.1:4191**. The default preview needs no account or provider credential.

## Workflow

1. Choose a fictional sample brand or configure a brand kit: company name, audience, tone, language, CTA and palette.
2. Add company knowledge as text or Markdown, such as product information, service details, FAQs and editorial guidelines.
3. Write a campaign brief to prepare a variant for each of the four channels.
4. Generate a content pack, inspect its source evidence and review the copy and branded visual for each channel.
5. Edit a post and approve its exact reviewed version. Changes to content or identity require renewed review.
6. Plan an editorial date and export the reviewed content and assets for a publishing workflow.

The starter brands and business documents are fictional. Uploaded company information stays in the selected workspace; it is sent to a model only when the operator explicitly enables live generation.

Template mode derives an optional hashtag from the company name. Its token is limited to 40 Unicode letters or digits to meet the studio's existing validation rule; names with no usable letters or digits produce no hashtag. The full brand name remains in the brand kit and artwork. Manually edited and live-generated hashtags still go through the same validation.

## Template preview and optional live generation

| Capability | Public / local template preview | Optional live backend |
| --- | --- | --- |
| Knowledge retrieval | Actual brand-scoped BM25 retrieval | Brand-scoped evidence supplied to agents |
| Copy preparation | Deterministic templates and retrieved business passages | Explicitly configured AI Gateway model |
| Visual identity | Brand palette, typography and generated SVG layouts | The same deterministic visual engine |
| Review | Source checks, editable copy and exact-version approval | The same review gates after model output |
| Storage | Browser storage on Pages; durable local state on the server | Local state plus Eve runtime sessions |
| External publishing | Reviewed content-pack export | Separate account/publishing setup is required |

The public preview labels its template mode. Observable retrieval and validation steps describe actual software operations. Live agent definitions are included in `agent/`; inference requires a configured model and the operator's own credentials.

## Architecture

```mermaid
flowchart LR
    Kit[Brand identity + voice] --> Scope[Selected brand context]
    Docs[Company TXT / MD knowledge] --> Retrieval[Chunking + BM25 retrieval]
    Scope --> Retrieval
    Brief[Campaign brief + channels] --> Retrieval
    Retrieval --> Preview[Template copy composition]
    Retrieval --> Live[Optional scoped Eve agents]
    Preview --> Review[Source + brand + channel checks]
    Live --> Review
    Kit --> Visual[Deterministic SVG visual renderer]
    Visual --> Review
    Review --> Approval[Human edit + exact-version approval]
    Approval --> Plan[Editorial plan]
    Approval --> Export[Copy + visuals + provenance export]
```

The browser demonstration and local server share the same domain engine. Brand scoping keeps one company's source material out of another company's generated pack. It is an application consistency boundary inside a single-user workspace, not hosted multi-tenant authorization.

The visual engine composes typography and shapes from the selected palette. SVG is the editable master; browser export also produces PNG and JPEG. The reviewed JSON content pack contains a manifest, copy, SVG masters and source provenance. Review downloaded assets in the intended platform before use.

## Channel preparation

The studio's dimensions are **preview presets**, not universal specifications for every surface or API.

| Channel | Content preparation | Documented boundary |
| --- | --- | --- |
| Instagram | Branded feed visual, caption and hashtags | The documented image publishing API limits captions to 2,200 characters and uses JPEG for image media. |
| Facebook | Page-oriented copy and a landscape preview | The studio's copy cap is an editorial choice; the Page Feed reference does not specify a universal text maximum. |
| LinkedIn | Professional context, source-backed detail and a clear CTA | LinkedIn documents a 3,000-character post limit. |
| WhatsApp | Direct-message text and a separate image caption | The text API allows 4,096 characters; image captions have a 1,024-character limit. |

WhatsApp is a direct-message channel rather than a public feed. An exported draft is not an approved WhatsApp message template or permission to send it. The calendar is an editorial plan; it does not post to social accounts.

References: [Instagram media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media), [Facebook Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/), [LinkedIn posts](https://www.linkedin.com/help/linkedin/answer/a528176), [WhatsApp text](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/text-messages), [WhatsApp images](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages).

## Optional live setup

1. Copy `.env.example` to `.env.local`.
2. Configure your own `AI_GATEWAY_API_KEY`, `AI_GATEWAY_MODEL` and `ENABLE_LIVE_MODE=true`.
3. Keep `EVE_SERVER_URL=http://127.0.0.1:4192` and start the services from this project directory:

```sh
# Terminal one: explicitly configured agent runtime
npm run agent:dev

# Terminal two: workspace and local API
npm start
```

Only enable live mode when you intend to make model requests. Provider usage can incur charges. The project does not create credentials or reuse saved account sessions during setup.

Live responses are checked against brand and source evidence before a campaign is stored. Malformed citation collections return an explicit validation error; they do not replace existing campaigns or approvals, and the application does not substitute template output for a failed live response.

## Verification

```sh
npm run check
npm run agent:build -- --skip-sandbox-prewarm
```

The checks exercise brand separation, retrieval, copy and visual validation, approval revisions, planning/export gates, persistence and local API boundaries with synthetic data. Malformed citation collections are tested as validation failures, including preservation of existing review state and stored campaigns. Model adapters are tested through fixtures so automated checks do not require paid inference.

The initial release passes 23 automated tests. Browser checks cover creating a brand, adding knowledge, generating and editing four variants, opening sources, approving content, planning and downloading JSON, PNG and JPEG. The mobile layout was checked at a 390-pixel viewport. Eve compilation and its runtime tool inventory were checked without running model inference.

A citation identifier establishes which passage was used; it does not prove that every statement is true. Numeric and banned-phrase checks are bounded safeguards, not a complete factual or legal review. The operator remains responsible for the facts, rights and suitability of a post.

## Public demo / GitHub Pages

```sh
npm run build
```

This exports the authored frontend, shared engine and fictional sample knowledge into `docs/` for GitHub Pages. Public mode uses browser storage. Server state, `.env` files, agent credentials and local workspaces are excluded from the public build.

Rebuild `docs/` after editing the frontend or shared engine. The CI workflow checks that the public build is reproducible.

## Deployment scope

The local API binds to loopback for a single operator. A hosted service needs authentication, authorization, tenant isolation, usage limits and an appropriate company-data retention policy. There are no live social-account connections in the portfolio demonstration.

MIT licensed. Third-party dependencies retain their own licenses.
