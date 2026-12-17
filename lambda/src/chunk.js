// Chunking sin dependencias: párrafos → frases → corte duro, con solape.
function chunk(text, size = 900, overlap = 120) {
  const units = [];
  for (const p of text.replace(/\r/g, "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)) {
    if (p.length <= size) { units.push(p); continue; }
    // PDFs suelen traer pocos saltos dobles: se parte por frases / saltos simples
    for (const s of p.split(/(?<=[.!?])\s+|\n/).map((x) => x.trim()).filter(Boolean)) {
      for (let i = 0; i < s.length; i += size) units.push(s.slice(i, i + size));
    }
  }
  const chunks = [];
  let cur = "";
  for (const u of units) {
    if (cur && (cur + "\n\n" + u).length > size) {
      chunks.push(cur);
      cur = cur.slice(-overlap) + "\n\n" + u;
    } else {
      cur = cur ? cur + "\n\n" + u : u;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

module.exports = { chunk };
