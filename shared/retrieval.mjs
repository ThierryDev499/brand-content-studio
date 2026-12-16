const STOP = new Set(
  "a an and are as at be by for from in is it of on or our that the this to us we with you your de da do das dos em e ou um uma para por com que na no nas nos ao aos as os o a se sua seu suas seus mais como sobre".split(
    " ",
  ),
);
export const normalize = (text) =>
  String(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const tokenize = (text) =>
  normalize(text)
    .match(/[a-z0-9]+/g)
    ?.filter((t) => t.length > 1 && !STOP.has(t)) || [];
export function chunkDocument(document, { size = 100, overlap = 18 } = {}) {
  if (size < 20 || overlap < 0 || overlap >= size)
    throw new Error("Invalid chunk configuration.");
  const words = [...document.text.matchAll(/\S+/g)],
    chunks = [];
  for (let offset = 0; offset < words.length; offset += size - overlap) {
    const start = words[offset].index,
      last = words[Math.min(offset + size, words.length) - 1];
    const end = last.index + last[0].length,
      prefix = document.text.slice(0, start);
    chunks.push({
      id: `${document.id}:c${chunks.length + 1}`,
      documentId: document.id,
      brandId: document.brandId,
      title: document.title,
      filename: document.filename,
      section:
        [...prefix.matchAll(/^#{1,4}\s+(.+)$/gm)].at(-1)?.[1] || "Knowledge",
      lineStart: prefix.split("\n").length,
      lineEnd: document.text.slice(0, end).split("\n").length,
      startsMidSentence: start > 0 && !/(?:[.!?]["')\]]?|\n)\s*$/.test(prefix),
      text: document.text.slice(start, end),
    });
    if (offset + size >= words.length) break;
  }
  return chunks;
}
export function searchKnowledge(query, documents, brandId, { limit = 6 } = {}) {
  if (typeof brandId !== "string" || !brandId)
    throw new Error("A brand scope is required.");
  const terms = [...new Set(tokenize(query))].slice(0, 40);
  const indexed = documents
    .filter((d) => d.brandId === brandId)
    .flatMap(chunkDocument)
    .map((chunk) => ({
      chunk,
      tokens: tokenize(`${chunk.title} ${chunk.section} ${chunk.text}`),
    }));
  if (!terms.length || !indexed.length) return [];
  const avg =
    indexed.reduce((sum, item) => sum + item.tokens.length, 0) / indexed.length;
  const dfs = new Map(
    terms.map((term) => [
      term,
      indexed.filter((i) => i.tokens.includes(term)).length,
    ]),
  );
  const ranked = indexed
    .map(({ chunk, tokens }) => {
      const frequencies = new Map();
      for (const t of tokens) frequencies.set(t, (frequencies.get(t) || 0) + 1);
      const score = terms.reduce((sum, t) => {
        const tf = frequencies.get(t) || 0,
          df = dfs.get(t);
        return (
          sum +
          (tf
            ? (Math.log(1 + (indexed.length - df + 0.5) / (df + 0.5)) *
                tf *
                2.3) /
              (tf + 1.3 * (0.25 + (0.75 * tokens.length) / avg))
            : 0)
        );
      }, 0);
      return { ...chunk, score: Number(score.toFixed(4)) };
    })
    .filter((c) => c.score > 0.1)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const count = new Map();
  return ranked
    .filter((c) => c.score >= ranked[0].score * 0.3)
    .filter((c) => {
      const n = count.get(c.documentId) || 0;
      count.set(c.documentId, n + 1);
      return n < 2;
    })
    .slice(0, limit);
}
export function completePassages(source) {
  const text = source.text.replace(/^#{1,4}[^\n]*(?:\n|$)/gm, "").trim();
  return text
    .split(/\n\s*\n/)
    .flatMap((p) => p.replace(/\n+/g, " ").split(/(?<=[.!?])\s+/))
    .filter(
      (s, i) =>
        s.length > 20 &&
        s.length < 550 &&
        /[.!?]["')\]]?$/.test(s) &&
        !(i === 0 && source.startsMidSentence),
    );
}
