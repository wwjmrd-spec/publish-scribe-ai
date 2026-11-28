import { describe, it, expect } from 'vitest';
import { removeDuplicateFrontMatter } from './formattedArticlePagination';
import { metafileSize } from './metafileImages';

describe('first-page-only front matter', () => {
  it('removes title, authors, affiliations and bold Abstract from the body', () => {
    const first = document.createElement('section');
    first.innerHTML = '<h1>The problem of minimum time</h1>';
    const root = document.createElement('div');
    root.innerHTML = `<p><strong>The problem of minimum time</strong></p><p>Adnan H1 and Muhamed B2</p>
      <p>1 Plamingo doo, Bosnia.</p><p>*Corresponding author E-mail: a@b.com</p>
      <p><strong>Abstract</strong></p><p>A procedure is proposed.</p>
      <p><strong>Introduction</strong></p><p>It was found that.</p>`;
    removeDuplicateFrontMatter(root, first);
    expect(root.textContent).not.toContain('Adnan');
    expect(root.textContent).not.toContain('A procedure is proposed');
    expect(root.children[0].textContent).toBe('Introduction');
    expect(root.textContent).toContain('It was found that.');
  });
});

describe('equation picture size', () => {
  it('reads EMF frame size in mm', () => {
    const buf = new ArrayBuffer(88);
    const v = new DataView(buf);
    v.setUint32(0, 1, true);
    v.setInt32(16, 99, true); v.setInt32(20, 19, true);
    v.setInt32(32, 2540, true); v.setInt32(36, 508, true); // 25.4mm x 5.08mm
    const s = metafileSize(buf, 'emf');
    expect(Math.round(s.w)).toBe(96);
    expect(Math.round(s.h)).toBe(19);
  });
});
