import { describe, it, expect } from 'vitest';
import { normalizeArticleCaptions } from './articleCaptions';

const format = (html: string) => {
  const root = document.createElement('div'); root.innerHTML = html;
  normalizeArticleCaptions(root); return root;
};
describe('article caption typography', () => {
  it('bolds only Table. 1: and preserves italic scientific text', () => {
    const root = format('<p><strong>Table 1: Results for <em>Escherichia coli</em> H<sub>2</sub>O</strong></p><table></table>');
    expect(root.querySelector('strong')?.textContent).toBe('Table. 1:');
    expect(root.querySelectorAll('strong')).toHaveLength(1);
    expect(root.querySelector('em')?.textContent).toBe('Escherichia coli');
    expect(root.querySelector('sub')?.textContent).toBe('2');
    expect(root.querySelector('p')?.style.fontWeight).toBe('normal');
  });
  it('supports both figure labels and caption numbering', () => {
    const root = format('<figure><p class="ww-caption">Fig. 1: <i>First</i> image</p></figure><figure><p>Figure: Next image</p></figure>');
    expect(Array.from(root.querySelectorAll('strong')).map(n => n.textContent)).toEqual(['Fig. 1:', 'Figure. 2:']);
    expect(root.querySelector('i')?.textContent).toBe('First');
    expect(root.querySelector('p')?.style.fontStyle).toBe('normal');
  });
  it('does not change prose or table cell content and is idempotent', () => {
    const root = format('<p>Table 1 shows the results.</p><table><tr><td><p>Table 2: cell text</p></td></tr></table><p style="font-style:italic">Table. 2: Caption</p>');
    const first = root.innerHTML;
    normalizeArticleCaptions(root);
    expect(root.innerHTML).toBe(first);
    expect(root.querySelector('td strong')).toBeNull();
    expect(root.querySelectorAll('p')[2].style.fontStyle).toBe('italic');
  });
});