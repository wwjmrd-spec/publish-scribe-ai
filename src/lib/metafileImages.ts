import { emfToSvg } from './emfToSvg';
/**
 * Word equations (Equation Editor / MathType OLE objects) arrive from DOCX as
 * EMF/WMF pictures, which browsers cannot display ("broken image"). Convert
 * them in place to PNG so the editor, preview, PDF and journal upload show them.
 */
const METAFILE_RE = /^data:image\/(x-)?(emf|wmf)(;[^,]*)?,/i;

const decodeBase64 = (dataUrl: string): ArrayBuffer => {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
};

const PX_PER_MM = 96 / 25.4;

export function metafileSize(buffer: ArrayBuffer, kind: 'emf' | 'wmf') {
  const v = new DataView(buffer);
  if (kind === 'emf' && v.byteLength >= 40 && v.getUint32(0, true) === 1) {
    const bl = v.getInt32(8, true), bt = v.getInt32(12, true), br = v.getInt32(16, true), bb = v.getInt32(20, true);
    const fl = v.getInt32(24, true), ft = v.getInt32(28, true), fr = v.getInt32(32, true), fb = v.getInt32(36, true);
    const extW = Math.max(1, br - bl + 1), extH = Math.max(1, bb - bt + 1);
    const frameW = ((fr - fl) / 100) * PX_PER_MM, frameH = ((fb - ft) / 100) * PX_PER_MM;
    const w = frameW > 1 ? frameW : extW, h = frameH > 1 ? frameH : extH;
    return { w, h, extW, extH };
  }
  if (kind === 'wmf' && v.byteLength >= 22 && v.getUint32(0, true) === 0x9ac6cdd7) {
    const l = v.getInt16(6, true), t = v.getInt16(8, true), r = v.getInt16(10, true), b = v.getInt16(12, true);
    const inch = v.getUint16(14, true) || 1440;
    const extW = Math.max(1, Math.abs(r - l)), extH = Math.max(1, Math.abs(b - t));
    return { w: (extW / inch) * 96, h: (extH / inch) * 96, extW, extH };
  }
  return { w: 200, h: 40, extW: 200, extH: 40 };
}

const svgToPng = (svg: string, w: number, h: number, scale = 3) =>
  new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('no canvas'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('svg render failed'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });

export async function metafileToSvg(buffer: ArrayBuffer, kind: 'emf' | 'wmf', w: number, h: number, extW: number, extH: number) {
  if (kind === 'emf') {
    const own = emfToSvg(buffer);
    if (own && own.drawn > 0) return own.svg;
  }
  const lib = await import('rtf.js');
  const Renderer = kind === 'emf' ? lib.EMFJS.Renderer : lib.WMFJS.Renderer;
  const svgEl = new Renderer(buffer).render({
    width: `${w}px`, height: `${h}px`, wExt: extW, hExt: extH, xExt: extW, yExt: extH, mapMode: 8,
  });
  if (!svgEl.getAttribute('xmlns')) svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(svgEl);
}

const cache = new Map<string, { src: string; w: number; h: number } | null>();

async function convertOne(src: string) {
  if (cache.has(src)) return cache.get(src)!;
  const m = src.match(METAFILE_RE);
  let out: { src: string; w: number; h: number } | null = null;
  try {
    const kind = (m![2].toLowerCase() as 'emf' | 'wmf');
    const buffer = decodeBase64(src);
    const { w, h, extW, extH } = metafileSize(buffer, kind);
    const svg = await metafileToSvg(buffer, kind, w, h, extW, extH);
    const png = await svgToPng(svg, w, h);
    out = { src: png, w, h };
  } catch (e) {
    console.warn('Equation picture could not be converted', e);
  }
  cache.set(src, out);
  return out;
}

/** Replace every EMF/WMF <img> under root with a PNG rendering. */
export async function convertMetafileImages(root: ParentNode | null | undefined): Promise<number> {
  if (!root) return 0;
  const imgs = Array.from(root.querySelectorAll('img')).filter((img) => METAFILE_RE.test(img.getAttribute('src') || ''));
  let converted = 0;
  for (const img of imgs) {
    const res = await convertOne(img.getAttribute('src') || '');
    if (!res) continue;
    img.setAttribute('src', res.src);
    // Charts/diagrams saved as metafiles sit in a figure: keep them as figures.
    const isFigure = !!img.closest('figure, .ww-figure') && !img.classList.contains('ww-equation-img');
    if (isFigure) {
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
      converted++;
      continue;
    }
    img.classList.add('ww-equation-img');
    if (!img.getAttribute('width') && !img.style.width) {
      img.style.width = `${Math.round(res.w)}px`;
      img.style.height = 'auto';
    }
    if (!img.getAttribute('alt') || /^IMG_/i.test(img.getAttribute('alt') || '')) img.setAttribute('alt', 'equation');
    converted++;
  }
  return converted;
}
