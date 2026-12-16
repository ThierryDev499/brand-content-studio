const SVG_NS = "http://www.w3.org/2000/svg";
const BLOCKED_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "animate",
  "animatemotion",
  "animatetransform",
  "set",
]);

function inspectSvg(source) {
  if (
    typeof source !== "string" ||
    source.length > 2_000_000 ||
    /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(source)
  ) {
    throw new Error("This visual is not a supported SVG export.");
  }
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const svg = document.documentElement;
  if (
    document.querySelector("parsererror") ||
    svg.localName !== "svg" ||
    svg.namespaceURI !== SVG_NS
  ) {
    throw new Error(
      "The visual could not be read. Regenerate it before exporting.",
    );
  }
  for (const element of document.querySelectorAll("*")) {
    if (
      element.namespaceURI !== SVG_NS ||
      BLOCKED_TAGS.has(element.localName.toLowerCase())
    ) {
      throw new Error("The visual contains unsupported active content.");
    }
    for (const attribute of element.attributes) {
      const key = attribute.localName.toLowerCase();
      const value = attribute.value.trim();
      if (
        key.startsWith("on") ||
        (key === "href" && !/^#[\w-]+$/.test(value))
      ) {
        throw new Error(
          "The visual contains an external reference or active content.",
        );
      }
      const withoutLocalReferences = value.replace(
        /url\(\s*['"]?#[\w-]+['"]?\s*\)/gi,
        "",
      );
      if (/url\s*\(|@import/i.test(withoutLocalReferences)) {
        throw new Error(
          "External images and fonts cannot be included in an export.",
        );
      }
    }
  }
  const width = Number(svg.getAttribute("width"));
  const height = Number(svg.getAttribute("height"));
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 32 ||
    height < 32 ||
    width > 4096 ||
    height > 4096 ||
    width * height > 8_000_000
  ) {
    throw new Error(
      "The visual dimensions are outside the supported export range.",
    );
  }
  return { width, height };
}

function filename(base, extension) {
  const clean = String(base || "brand-post")
    .replace(/\.(?:svg|png|jpe?g|json)$/i, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return `${clean || "brand-post"}.${extension}`;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSvg(svg, basename = "brand-post") {
  inspectSvg(svg);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  saveBlob(blob, filename(basename, "svg"));
  return blob;
}

export async function rasterizeSvg(svg, format = "png") {
  const { width, height } = inspectSvg(svg);
  if (!["png", "jpeg", "jpg"].includes(format))
    throw new Error("Choose PNG or JPEG for raster export.");
  const mime = format === "png" ? "image/png" : "image/jpeg";
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () =>
        reject(
          new Error("The visual could not be rasterized in this browser."),
        );
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Visual export is unavailable in this browser.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, mime, 0.94),
    );
    canvas.width = 1;
    canvas.height = 1;
    if (!blob || blob.type !== mime)
      throw new Error(
        "This browser did not produce the selected image format.",
      );
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadRaster(
  svg,
  basename = "brand-post",
  format = "png",
) {
  const blob = await rasterizeSvg(svg, format);
  saveBlob(blob, filename(basename, format === "png" ? "png" : "jpg"));
  return blob;
}

export function downloadJson(data, basename = "brand-content-pack") {
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], {
    type: "application/json;charset=utf-8",
  });
  saveBlob(blob, filename(basename, "json"));
  return blob;
}
