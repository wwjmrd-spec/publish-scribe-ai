// Converts native Word equations (OMML, <m:oMath>/<m:oMathPara>) to inline HTML.
// mammoth drops OMML entirely, so the formatter swaps each equation for a
// [[WWMATH:n]] text token before mammoth runs and expands it afterwards.

interface XNode { name: string; attrs: Record<string, string>; children: XNode[]; text?: string }

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e] ?? m;
  });
}
function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function parseXml(xml: string): XNode {
  const root: XNode = { name: "#root", attrs: {}, children: [] };
  const stack: XNode[] = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) { top.children.push({ name: "#text", attrs: {}, children: [], text: decode(m[5]) }); continue; }
    if (!m[2]) continue;
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs: Record<string, string> = {};
    (m[3] || "").replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_x, k, a, b) => { attrs[k] = decode(a ?? b ?? ""); return ""; });
    const node: XNode = { name: m[2], attrs, children: [] };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const kid = (n: XNode | undefined, name: string) => n?.children.find((c) => c.name === name);
const kids = (n: XNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];
const val = (n: XNode | undefined, prName: string, prop: string): string | undefined => {
  const p = kid(kid(n, prName), prop);
  return p ? p.attrs["m:val"] ?? "" : undefined;
};

const STACK = "display:inline-block;vertical-align:middle;text-align:center;line-height:1.1;";
const ROW = "display:block;";
function stack(top: string, bottom: string, line = false): string {
  return `<span style="${STACK}"><span style="${ROW}${line ? "border-bottom:1px solid currentColor;" : ""}padding:0 2px;">${top}</span><span style="${ROW}padding:0 2px;">${bottom}</span></span>`;
}
function scripts(sup: string, sub: string): string {
  return `<span style="display:inline-block;vertical-align:middle;line-height:1;text-align:left;font-size:72%;"><span style="${ROW}">${sup || "&#8203;"}</span><span style="${ROW}">${sub || "&#8203;"}</span></span>`;
}

function runText(r: XNode): string {
  const plain = val(r, "m:rPr", "m:sty") === "p" || kid(kid(r, "m:rPr"), "m:nor") !== undefined;
  let out = "";
  for (const t of r.children) {
    if (t.name !== "m:t" && t.name !== "w:t") continue;
    const s = t.children.map((c) => c.text ?? "").join("");
    out += plain ? esc(s) : esc(s).replace(/[A-Za-z\u03b1-\u03c9\u03d1\u03d5\u03f5]+/g, (w) => `<i>${w}</i>`);
  }
  return out;
}

function inner(n: XNode | undefined): string {
  if (!n) return "";
  return n.children.map(conv).join("");
}

function conv(n: XNode): string {
  switch (n.name) {
    case "m:r": return runText(n);
    case "w:r": return runText(n);
    case "m:e": case "m:num": case "m:den": case "m:sub": case "m:sup": case "m:deg": case "m:lim": case "m:fName": case "m:oMath":
      return inner(n);
    case "m:sSub": return `${inner(kid(n, "m:e"))}<sub>${inner(kid(n, "m:sub"))}</sub>`;
    case "m:sSup": return `${inner(kid(n, "m:e"))}<sup>${inner(kid(n, "m:sup"))}</sup>`;
    case "m:sSubSup": return `${inner(kid(n, "m:e"))}${scripts(inner(kid(n, "m:sup")), inner(kid(n, "m:sub")))}`;
    case "m:sPre": return `${scripts(inner(kid(n, "m:sup")), inner(kid(n, "m:sub")))}${inner(kid(n, "m:e"))}`;
    case "m:f": {
      const type = val(n, "m:fPr", "m:type");
      const num = inner(kid(n, "m:num")), den = inner(kid(n, "m:den"));
      if (type === "lin") return `${num}/${den}`;
      if (type === "skw") return `<sup>${num}</sup>/<sub>${den}</sub>`;
      return stack(num, den, type !== "noBar");
    }
    case "m:rad": {
      const hide = val(n, "m:radPr", "m:degHide");
      const deg = hide === "1" || hide === "on" || hide === "true" || hide === "" ? "" : inner(kid(n, "m:deg"));
      return `${deg ? `<sup>${deg}</sup>` : ""}&#8730;<span style="border-top:1px solid currentColor;padding:0 1px;">${inner(kid(n, "m:e"))}</span>`;
    }
    case "m:d": {
      const beg = val(n, "m:dPr", "m:begChr"), end = val(n, "m:dPr", "m:endChr"), sep = val(n, "m:dPr", "m:sepChr");
      return esc(beg ?? "(") + kids(n, "m:e").map(inner).join(esc(sep ?? "|")) + esc(end ?? ")");
    }
    case "m:nary": {
      const chr = val(n, "m:naryPr", "m:chr") ?? "\u222b";
      const sub = inner(kid(n, "m:sub")), sup = inner(kid(n, "m:sup"));
      const sym = `<span style="font-size:140%;vertical-align:middle;">${esc(chr)}</span>`;
      const loc = val(n, "m:naryPr", "m:limLoc") ?? (chr === "\u222b" || chr === "\u222c" || chr === "\u222d" || chr === "\u222e" ? "subSup" : "undOvr");
      const lims = !sub && !sup ? sym
        : loc === "undOvr"
          ? `<span style="${STACK}"><span style="${ROW}font-size:72%;">${sup || "&#8203;"}</span><span style="${ROW}">${sym}</span><span style="${ROW}font-size:72%;">${sub || "&#8203;"}</span></span>`
          : sym + scripts(sup, sub);
      return `${lims}${inner(kid(n, "m:e"))}`;
    }
    case "m:func": return `${inner(kid(n, "m:fName"))}&#8201;${inner(kid(n, "m:e"))}`;
    case "m:acc": {
      const chr = val(n, "m:accPr", "m:chr") ?? "\u0302";
      const shown = /[\u0300-\u036f]/.test(chr) ? "\u00a0" + chr : chr;
      return stack(`<span style="font-size:80%;">${esc(shown)}</span>`, inner(kid(n, "m:e")));
    }
    case "m:bar": {
      const top = val(n, "m:barPr", "m:pos") === "top";
      return `<span style="${top ? "border-top" : "border-bottom"}:1px solid currentColor;">${inner(kid(n, "m:e"))}</span>`;
    }
    case "m:groupChr": {
      const chr = val(n, "m:groupChrPr", "m:chr") ?? "\u23df";
      const top = val(n, "m:groupChrPr", "m:pos") === "top";
      const e = inner(kid(n, "m:e")), c = `<span style="font-size:80%;">${esc(chr)}</span>`;
      return top ? stack(c, e) : stack(e, c);
    }
    case "m:limLow": return stack(inner(kid(n, "m:e")), `<span style="font-size:72%;">${inner(kid(n, "m:lim"))}</span>`);
    case "m:limUpp": return stack(`<span style="font-size:72%;">${inner(kid(n, "m:lim"))}</span>`, inner(kid(n, "m:e")));
    case "m:eqArr":
      return `<span style="display:inline-block;vertical-align:middle;text-align:center;">${kids(n, "m:e").map((e) => `<span style="${ROW}">${inner(e)}</span>`).join("")}</span>`;
    case "m:m":
      return `<span style="display:inline-table;vertical-align:middle;border-collapse:collapse;">${kids(n, "m:mr").map((r) =>
        `<span style="display:table-row;">${kids(r, "m:e").map((e) => `<span style="display:table-cell;padding:1px 6px;text-align:center;">${inner(e)}</span>`).join("")}</span>`).join("")}</span>`;
    case "m:phant": {
      const show = val(n, "m:phantPr", "m:show");
      return show === "0" || show === "off" ? "" : inner(kid(n, "m:e"));
    }
    case "m:box": case "m:borderBox": return inner(kid(n, "m:e"));
    case "#text": return "";
    default:
      if (/Pr$/.test(n.name)) return "";
      return inner(n);
  }
}

const MATH_STYLE = "font-family:'Cambria Math','STIX Two Math','Times New Roman',serif;";

/** HTML for one <m:oMath> or <m:oMathPara> XML fragment. */
export function ommlToHtml(xml: string): string {
  const root = parseXml(xml);
  const top = root.children.find((c) => c.name === "m:oMathPara" || c.name === "m:oMath");
  if (!top) return "";
  if (top.name === "m:oMathPara") {
    const lines = kids(top, "m:oMath").map((o) => `<span style="display:block;">${conv(o)}</span>`).join("");
    return `<span class="ww-math ww-math-display" style="${MATH_STYLE}display:block;text-align:center;margin:6px 0;">${lines}</span>`;
  }
  return `<span class="ww-math" style="${MATH_STYLE}">${conv(top)}</span>`;
}

/** Plain linear text of an equation (for AI metadata / raw text). */
export function ommlToText(xml: string): string {
  return (xml.match(/<m:t(?:\s[^>]*)?>([^<]*)<\/m:t>/g) || []).map((t) => decode(t.replace(/<[^>]+>/g, ""))).join("");
}

export const MATH_TOKEN_RE = /\[\[WWMATH:(\d+)\]\]/g;

/** Swap every equation in a WordprocessingML part for a [[WWMATH:n]] text run. */
export function tokenizeOmml(xml: string, out: { html: string; text: string }[]): string {
  const swap = (frag: string) => {
    const n = out.length;
    out.push({ html: ommlToHtml(frag), text: ommlToText(frag) });
    return `<w:r><w:t xml:space="preserve">[[WWMATH:${n}]]</w:t></w:r>`;
  };
  return xml
    .replace(/<m:oMathPara(?=[\s>])[\s\S]*?<\/m:oMathPara>/g, swap)
    .replace(/<m:oMath(?=[\s>])[\s\S]*?<\/m:oMath>/g, swap);
}

export function expandMathTokens(html: string, maths: { html: string }[]): string {
  return html.replace(MATH_TOKEN_RE, (_m, i) => maths[Number(i)]?.html ?? "");
}
export function mathTokensToText(text: string, maths: { text: string }[]): string {
  return text.replace(MATH_TOKEN_RE, (_m, i) => maths[Number(i)]?.text ?? "");
}

/** Copy of a .docx whose Word equations are replaced by their linear text (for text-only readers). */
export async function docxWithMathAsText(buffer: Uint8Array): Promise<Uint8Array> {
  try {
    const { default: JSZip } = await import("npm:jszip@3.10.1");
    const zip = await JSZip.loadAsync(buffer);
    const doc = zip.file("word/document.xml");
    if (!doc) return buffer;
    const xml = await doc.async("string");
    if (!/<m:oMath/.test(xml)) return buffer;
    const maths: { html: string; text: string }[] = [];
    const tokenized = tokenizeOmml(xml, maths);
    const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    zip.file("word/document.xml", tokenized.replace(MATH_TOKEN_RE, (_m, i) => escXml(maths[Number(i)]?.text ?? "")));
    return await zip.generateAsync({ type: "uint8array" });
  } catch {
    return buffer;
  }
}
