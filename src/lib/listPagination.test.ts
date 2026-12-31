import { describe, it, expect } from 'vitest';
import { splitListIntoElements } from './formattedArticlePagination';

const split = (attrs = '', values: string[] = Array(9).fill('')) => {
  const host = document.createElement('div');
  host.innerHTML = `<ol ${attrs}>${values.map((value, i) => `<li ${value}>Item ${i + 1}<ul><li>Nested</li></ul></li>`).join('')}</ol>`;
  const measure = document.createElement('div');
  Object.defineProperty(measure, 'scrollHeight', { get: () => measure.querySelector('ol')?.children.length * 20 });
  return splitListIntoElements(host.firstElementChild as HTMLElement, measure, 100).map(html => {
    const page = document.createElement('div'); page.innerHTML = html;
    return page.firstElementChild as HTMLOListElement;
  });
};
describe('printed list continuation', () => {
  it('continues at 6 after five items, retaining nested lists', () => {
    const pages = split();
    expect(pages.map(p => p.start)).toEqual([1, 6]);
    expect(pages[1].children[0].textContent).toBe('Item 6Nested');
    expect(pages.reduce((n, p) => n + p.children.length, 0)).toBe(9);
  });
  it('retains a non-default start and letter style', () => {
    const pages = split('start="7" type="a"');
    expect(pages.map(p => p.start)).toEqual([7, 12]);
    expect(pages[1].type).toBe('a');
  });
  it('accounts for an explicit item value before the break', () => {
    expect(split('', ['', '', 'value="20"', '', '', '', '', '', '']).map(p => p.start)).toEqual([1, 23]);
  });
  it('continues reversed numbering and repeated splits', () => {
    const pages = split('reversed');
    expect(pages.map(p => p.start)).toEqual([9, 4]);
    const measure = document.createElement('div');
    Object.defineProperty(measure, 'scrollHeight', { get: () => measure.querySelector('ol')?.children.length * 20 });
    expect(splitListIntoElements(pages[1], measure, 40).join('')).toContain('start="2"');
  });
});