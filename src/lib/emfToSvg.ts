/**
 * Minimal EMF → SVG renderer for Word/MathType equation pictures (text with
 * per-glyph advances, lines, polygons, beziers). General-purpose EMF libraries
 * skip text records, which is where equations live.
 */
const SYMBOL: Record<number, string> = {};
'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'.split('').forEach((c, i) => { SYMBOL[0x41 + i] = c; });
'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'.split('').forEach((c, i) => { SYMBOL[0x61 + i] = c; });
Object.assign(SYMBOL, {
  0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2a: '∗', 0x2d: '−', 0x40: '≅', 0x5c: '∴', 0x5e: '⊥', 0x60: '‾', 0x7e: '∼',
  0xa1: 'ϒ', 0xa2: '′', 0xa3: '≤', 0xa4: '⁄', 0xa5: '∞', 0xa6: 'ƒ', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓',
  0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥', 0xb4: '×', 0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…',
  0xc4: '⊗', 0xc5: '⊕', 0xc6: '∅', 0xc7: '∩', 0xc8: '∪', 0xc9: '⊃', 0xca: '⊇', 0xcb: '⊄', 0xcc: '⊂', 0xcd: '⊆', 0xce: '∈', 0xcf: '∉',
  0xd0: '∠', 0xd1: '∇', 0xd5: '∏', 0xd6: '√', 0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨', 0xdb: '⇔', 0xdc: '⇐', 0xdd: '⇑', 0xde: '⇒', 0xdf: '⇓',
  0xe0: '◊', 0xe1: '〈', 0xe5: '∑', 0xe6: '⎛', 0xe7: '⎜', 0xe8: '⎝', 0xe9: '⎡', 0xea: '⎢', 0xeb: '⎣', 0xec: '⎧', 0xed: '⎨', 0xee: '⎩', 0xef: '⎪',
  0xf1: '〉', 0xf2: '∫', 0xf3: '⌠', 0xf4: '⎮', 0xf5: '⌡', 0xf6: '⎞', 0xf7: '⎟', 0xf8: '⎠', 0xf9: '⎤', 0xfa: '⎥', 0xfb: '⎦', 0xfc: '⎫', 0xfd: '⎬', 0xfe: '⎭',
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const color = (v: DataView, o: number) => `rgb(${v.getUint8(o)},${v.getUint8(o + 1)},${v.getUint8(o + 2)})`;

type Pen = { kind: 'pen'; color: string; width: number; none: boolean };
type Brush = { kind: 'brush'; color: string; none: boolean };
type Font = { kind: 'font'; height: number; weight: number; italic: boolean; face: string; escapement: number };
type Obj = Pen | Brush | Font;

export function emfToSvg(buffer: ArrayBuffer): { svg: string; width: number; height: number; drawn: number } | null {
  const v = new DataView(buffer);
  if (v.byteLength < 88 || v.getUint32(0, true) !== 1) return null;
  const bl = v.getInt32(8, true), bt = v.getInt32(12, true), br = v.getInt32(16, true), bb = v.getInt32(20, true);
  const devW = Math.max(1, br - bl + 1), devH = Math.max(1, bb - bt + 1);

  let winOrg = [0, 0], winExt = [1, 1], vpOrg = [0, 0], vpExt = [1, 1], mapMode = 1;
  const tx = (x: number) => (mapMode === 1 ? x - winOrg[0] + vpOrg[0] : (x - winOrg[0]) * (vpExt[0] / winExt[0]) + vpOrg[0]) - bl;
  const ty = (y: number) => (mapMode === 1 ? y - winOrg[1] + vpOrg[1] : (y - winOrg[1]) * (vpExt[1] / winExt[1]) + vpOrg[1]) - bt;
  const sx = () => (mapMode === 1 ? 1 : Math.abs(vpExt[0] / winExt[0]));
  const sy = () => (mapMode === 1 ? 1 : Math.abs(vpExt[1] / winExt[1]));

  const objects: (Obj | undefined)[] = [];
  let pen: Pen = { kind: 'pen', color: '#000', width: 1, none: false };
  let brush: Brush = { kind: 'brush', color: '#fff', none: false };
  let font: Font = { kind: 'font', height: 12, weight: 400, italic: false, face: 'Times New Roman', escapement: 0 };
  let textColor = '#000', textAlign = 0, cur = [0, 0];
  const stack: unknown[] = [];
  const out: string[] = [];
  let drawn = 0;

  const stroke = () => (pen.none ? 'none' : pen.color);
  const strokeW = () => Math.max(0.6, pen.width * sx());
  const fill = () => (brush.none ? 'none' : brush.color);
  const points16 = (off: number, n: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) pts.push([tx(v.getInt16(off + i * 4, true)), ty(v.getInt16(off + i * 4 + 2, true))]);
    return pts;
  };
  const ptsStr = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

  let off = 0;
  for (let guard = 0; off + 8 <= v.byteLength && guard < 200000; guard++) {
    const type = v.getUint32(off, true);
    const size = v.getUint32(off + 4, true);
    if (size < 8 || off + size > v.byteLength) break;
    const o = off;
    try {
      switch (type) {
        case 9: winExt = [v.getInt32(o + 8, true) || 1, v.getInt32(o + 12, true) || 1]; break;
        case 10: winOrg = [v.getInt32(o + 8, true), v.getInt32(o + 12, true)]; break;
        case 11: vpExt = [v.getInt32(o + 8, true) || 1, v.getInt32(o + 12, true) || 1]; break;
        case 12: vpOrg = [v.getInt32(o + 8, true), v.getInt32(o + 12, true)]; break;
        case 17: mapMode = v.getUint32(o + 8, true); break;
        case 22: textAlign = v.getUint32(o + 8, true); break;
        case 24: textColor = color(v, o + 8); break;
        case 27: cur = [v.getInt32(o + 8, true), v.getInt32(o + 12, true)]; break;
        case 54: {
          const nx = v.getInt32(o + 8, true), ny = v.getInt32(o + 12, true);
          if (!pen.none) { out.push(`<line x1="${tx(cur[0])}" y1="${ty(cur[1])}" x2="${tx(nx)}" y2="${ty(ny)}" stroke="${stroke()}" stroke-width="${strokeW()}"/>`); drawn++; }
          cur = [nx, ny];
          break;
        }
        case 33: stack.push({ pen, brush, font, textColor, textAlign, winOrg, winExt, vpOrg, vpExt, mapMode }); break;
        case 34: {
          const s = stack.pop() as any;
          if (s) ({ pen, brush, font, textColor, textAlign, winOrg, winExt, vpOrg, vpExt, mapMode } = s);
          break;
        }
        case 38: objects[v.getUint32(o + 8, true)] = { kind: 'pen', none: v.getUint32(o + 12, true) === 5, width: v.getInt32(o + 16, true) || 1, color: color(v, o + 24) }; break;
        case 95: objects[v.getUint32(o + 8, true)] = { kind: 'pen', none: (v.getUint32(o + 28, true) & 0xf) === 5, width: v.getUint32(o + 32, true) || 1, color: color(v, o + 40) }; break;
        case 39: objects[v.getUint32(o + 8, true)] = { kind: 'brush', none: v.getUint32(o + 12, true) === 1, color: color(v, o + 16) }; break;
        case 82: {
          let face = '';
          for (let i = 0; i < 32; i++) { const c = v.getUint16(o + 40 + i * 2, true); if (!c) break; face += String.fromCharCode(c); }
          objects[v.getUint32(o + 8, true)] = {
            kind: 'font', height: Math.abs(v.getInt32(o + 12, true)) || 12, escapement: v.getInt32(o + 20, true),
            weight: v.getInt32(o + 28, true) || 400, italic: v.getUint8(o + 32) !== 0, face: face || 'Times New Roman',
          };
          break;
        }
        case 37: {
          const idx = v.getUint32(o + 8, true);
          if (idx & 0x80000000) {
            const s = idx & 0x7fffffff;
            if (s === 0) brush = { kind: 'brush', color: '#fff', none: false };
            else if (s >= 1 && s <= 4) brush = { kind: 'brush', color: ['#fff', '#c0c0c0', '#808080', '#404040', '#000'][s], none: false };
            else if (s === 5) brush = { kind: 'brush', color: 'none', none: true };
            else if (s === 6) pen = { kind: 'pen', color: '#fff', width: 1, none: false };
            else if (s === 7) pen = { kind: 'pen', color: '#000', width: 1, none: false };
            else if (s === 8) pen = { kind: 'pen', color: 'none', width: 0, none: true };
          } else {
            const ob = objects[idx];
            if (ob?.kind === 'pen') pen = ob; else if (ob?.kind === 'brush') brush = ob; else if (ob?.kind === 'font') font = ob;
          }
          break;
        }
        case 40: objects[v.getUint32(o + 8, true)] = undefined; break;
        case 43: {
          const l = tx(v.getInt32(o + 8, true)), t = ty(v.getInt32(o + 12, true)), r = tx(v.getInt32(o + 16, true)), b = ty(v.getInt32(o + 20, true));
          out.push(`<rect x="${Math.min(l, r)}" y="${Math.min(t, b)}" width="${Math.abs(r - l)}" height="${Math.abs(b - t)}" fill="${fill()}" stroke="${stroke()}" stroke-width="${strokeW()}"/>`); drawn++;
          break;
        }
        case 85: case 86: case 87: case 88: case 89: {
          const n = v.getUint32(o + 24, true);
          const pts = points16(o + 28, n);
          if (type === 86) out.push(`<polygon points="${ptsStr(pts)}" fill="${fill()}" stroke="${stroke()}" stroke-width="${strokeW()}"/>`);
          else if (type === 87) out.push(`<polyline points="${ptsStr(pts)}" fill="none" stroke="${stroke()}" stroke-width="${strokeW()}"/>`);
          else if (type === 89) out.push(`<polyline points="${ptsStr([[tx(cur[0]), ty(cur[1])], ...pts])}" fill="none" stroke="${stroke()}" stroke-width="${strokeW()}"/>`);
          else {
            const start = type === 88 ? [[tx(cur[0]), ty(cur[1])] as [number, number], ...pts] : pts;
            let d = `M${start[0][0]},${start[0][1]}`;
            for (let i = 1; i + 2 < start.length + 0 && i + 2 <= start.length - 1 + 1; i += 3) {
              if (!start[i + 2]) break;
              d += ` C${start[i][0]},${start[i][1]} ${start[i + 1][0]},${start[i + 1][1]} ${start[i + 2][0]},${start[i + 2][1]}`;
            }
            out.push(`<path d="${d}" fill="none" stroke="${stroke()}" stroke-width="${strokeW()}"/>`);
          }
          if (n && (type === 88 || type === 89)) cur = [v.getInt16(o + 28 + (n - 1) * 4, true), v.getInt16(o + 30 + (n - 1) * 4, true)];
          drawn++;
          break;
        }
        case 91: case 90: {
          const nPolys = v.getUint32(o + 24, true);
          let p = o + 32 + nPolys * 4;
          let d = '';
          for (let k = 0; k < nPolys; k++) {
            const c = v.getUint32(o + 32 + k * 4, true);
            const pts = points16(p, c);
            p += c * 4;
            if (pts.length) d += `M${ptsStr(pts).replace(/ /g, ' L')} ${type === 91 ? 'Z ' : ''}`;
          }
          out.push(`<path d="${d}" fill="${type === 91 ? fill() : 'none'}" fill-rule="evenodd" stroke="${stroke()}" stroke-width="${strokeW()}"/>`); drawn++;
          break;
        }
        case 84: case 83: {
          const rx = v.getInt32(o + 36, true), ry = v.getInt32(o + 40, true);
          const n = v.getUint32(o + 44, true), offStr = v.getUint32(o + 48, true), offDx = v.getUint32(o + 72, true);
          if (!n) break;
          const isSymbol = /symbol/i.test(font.face);
          const chars: string[] = [];
          for (let i = 0; i < n; i++) {
            let code = type === 84 ? v.getUint16(o + offStr + i * 2, true) : v.getUint8(o + offStr + i);
            if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000;
            chars.push(isSymbol && SYMBOL[code] ? SYMBOL[code] : String.fromCharCode(code));
          }
          const xs: number[] = [];
          let ax = rx;
          for (let i = 0; i < n; i++) {
            xs.push(tx(ax));
            ax += offDx ? v.getInt32(o + offDx + i * 4, true) : font.height * 0.5;
          }
          const size = font.height * sy();
          const anchor = (textAlign & 6) === 6 ? 'middle' : (textAlign & 6) === 2 ? 'end' : 'start';
          const vAlign = (textAlign & 24) === 24 ? 0 : (textAlign & 8) === 8 ? -0.2 : 0.8;
          const y = ty(ry) + size * vAlign;
          const family = isSymbol ? "'Cambria Math','STIX Two Math','Times New Roman',serif" : `'${esc(font.face)}','Times New Roman',serif`;
          const xAttr = anchor === 'start' ? xs.map((x) => x.toFixed(2)).join(' ') : xs[0].toFixed(2);
          out.push(`<text x="${xAttr}" y="${y.toFixed(2)}" font-size="${size.toFixed(2)}" font-family="${family}" font-weight="${font.weight >= 600 ? 'bold' : 'normal'}" font-style="${font.italic ? 'italic' : 'normal'}" fill="${textColor}" text-anchor="${anchor}" xml:space="preserve">${esc(chars.join(''))}</text>`);
          drawn++;
          break;
        }
        case 14: off = v.byteLength; continue;
        default: break;
      }
    } catch { /* skip malformed record */ }
    off += size;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${devW} ${devH}" width="${devW}" height="${devH}">${out.join('')}</svg>`;
  return { svg, width: devW, height: devH, drawn };
}
