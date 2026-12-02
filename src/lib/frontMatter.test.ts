import { describe, it, expect } from 'vitest';
import { removeDuplicateFrontMatter, removeDuplicateReferenceSections } from './formattedArticlePagination';
import { metafileSize } from './metafileImages';

describe('first-page-only front matter', () => {
  it('removes title, authors, affiliations and bold Abstract from the body', () => {
    const first = document.createElement('section');
    first.innerHTML = '<h1>The problem of minimum time</h1><p class="ww-authors">Adnan H1 and Muhamed B2</p><p class="ww-affil">1 Plamingo doo, Bosnia.</p><p data-front-matter>*Corresponding author E-mail: a@b.com</p><p class="ww-abstract">A procedure is proposed.</p>';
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
  it('preserves unheaded body paragraphs after the keyword line', () => {
    const first=document.createElement('section');
    first.innerHTML='<h1>Title</h1><p class="ww-abstract">Source abstract.</p><span class="ww-keywords">Physics, Energy</span>';
    const root=document.createElement('div');
    root.innerHTML='<h1>Title</h1><p><b>Abstract</b></p><p>Source abstract.</p><p>Keywords: Physics, Energy</p><p>Opening body without a heading.</p><h2>Introduction</h2><p>More body.</p><h2>Abstract interpretation</h2><p>Final content.</p>';
    removeDuplicateFrontMatter(root,first);
    expect(root.children[0].textContent).toBe('Opening body without a heading.');
    expect(root.textContent).toContain('Final content.');
  });
  it('keeps different reference lists and sections between repeated reference headings', () => {
    const root=document.createElement('div');
    root.innerHTML='<h2>References</h2><ol><li>First reference.</li></ol><h2>Appendix</h2><p>Important appendix text.</p><h2>References</h2><ol><li>Additional reference.</li></ol>';
    const original=root.innerHTML;
    removeDuplicateReferenceSections(root);
    expect(root.innerHTML).toBe(original);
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
