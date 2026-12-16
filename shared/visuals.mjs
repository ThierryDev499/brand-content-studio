export const CHANNELS = Object.freeze({
  instagram: {
    label: "Instagram",
    width: 1080,
    height: 1350,
    maxChars: 2200,
    kind: "feed",
    limitLabel: "Caption limit",
  },
  linkedin: {
    label: "LinkedIn",
    width: 1200,
    height: 627,
    maxChars: 3000,
    kind: "feed",
    limitLabel: "Post limit",
  },
  whatsapp: {
    label: "WhatsApp",
    width: 1080,
    height: 1080,
    maxChars: 4096,
    kind: "direct-message",
    limitLabel: "Text message limit; image captions have a separate limit",
  },
  facebook: {
    label: "Facebook",
    width: 1200,
    height: 630,
    maxChars: 2000,
    kind: "feed",
    limitLabel: "Studio editorial cap, not an API limit",
  },
});
export const escapeXml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
function luminance(hex) {
  const rgb = hex
    .replace("#", "")
    .match(/../g)
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
export function contrastRatio(a, b) {
  const l = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Number(((l[0] + 0.05) / (l[1] + 0.05)).toFixed(2));
}
function wrap(text, max = 25, lines = 4) {
  const words = String(text)
      .split(/\s+/)
      .flatMap((word) => {
        const chars = Array.from(word),
          parts = [];
        for (let start = 0; start < chars.length; start += max)
          parts.push(chars.slice(start, start + max).join(""));
        return parts;
      }),
    rows = [];
  let row = "";
  for (const word of words) {
    if ((row + " " + word).trim().length > max && row) {
      rows.push(row);
      row = word;
    } else row = (row + " " + word).trim();
  }
  if (row) rows.push(row);
  if (rows.length > lines) {
    rows.length = lines;
    rows[lines - 1] =
      Array.from(rows[lines - 1])
        .slice(0, max - 1)
        .join("") + "…";
  }
  return rows;
}
const fit = (value, size, width) =>
  Array.from(String(value)).length * size * 0.65 > width
    ? ` textLength="${width}" lengthAdjust="spacingAndGlyphs"`
    : "";
export function renderVisual(brand, post) {
  const preset = CHANNELS[post.channel];
  if (!preset) throw new Error("Unknown channel.");
  const { width: w, height: h } = preset,
    { primary, accent, background, text } = brand.colors;
  const portrait = h > w,
    size = portrait ? 82 : 66,
    left = 78,
    y = portrait ? 330 : 226;
  const title = wrap(post.headline, portrait ? 22 : 31, portrait ? 5 : 3);
  const buttonWidth = Math.min(
    w - 156,
    Math.max(290, post.cta.length * 13 + 48),
  );
  const buttonText =
    contrastRatio("#FFFFFF", primary) >= contrastRatio("#000000", primary)
      ? "#FFFFFF"
      : "#000000";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeXml(post.altText)}"><title>${escapeXml(post.headline)}</title><desc>${escapeXml(post.altText)} — Editable SVG master; rasterize before social upload.</desc><rect width="${w}" height="${h}" fill="${background}"/><circle cx="${w - 25}" cy="105" r="220" fill="${accent}" opacity=".13"/><path d="M${w - 270} ${h} Q ${w - 40} ${h - 390} ${w + 160} ${h - 110}" fill="none" stroke="${primary}" stroke-width="110" opacity=".15"/><rect x="${left}" y="72" width="44" height="8" rx="4" fill="${primary}"/><text x="${left}" y="126" fill="${text}" font-family="Arial,Helvetica,sans-serif" font-size="25" font-weight="700"${fit(brand.name, 25, w - 156)}>${escapeXml(brand.name)}</text><text x="${left}" y="${y - 65}" fill="${text}" font-family="Arial,Helvetica,sans-serif" font-size="20"${fit(brand.tagline, 20, w - 156)}>${escapeXml(brand.tagline)}</text><text fill="${text}" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="700">${title.map((line, i) => `<tspan x="${left}" y="${y + i * size * 1.12}"${fit(line, size, w - 156)}>${escapeXml(line)}</tspan>`).join("")}</text><rect x="${left}" y="${h - 157}" width="${buttonWidth}" height="66" rx="14" fill="${primary}"/><text x="${left + 24}" y="${h - 115}" fill="${buttonText}" font-family="Arial,Helvetica,sans-serif" font-size="24" font-weight="700"${fit(post.cta, 24, buttonWidth - 48)}>${escapeXml(post.cta)}</text><text x="${left}" y="${h - 44}" fill="${text}" font-family="Arial,Helvetica,sans-serif" font-size="17"${fit(brand.website, 17, w - 156)}>${escapeXml(brand.website)}</text></svg>`;
  return {
    svg,
    width: w,
    height: h,
    contrastRatio: contrastRatio(text, background),
    ctaContrastRatio: contrastRatio(buttonText, primary),
  };
}
