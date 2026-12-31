import { it, expect } from 'vitest';
import { materializeOrderedListMarkers } from './printedListMarkers';
it('prints continued numbers as capture-safe text without changing list content', () => {
  const root = document.createElement('div');
  root.innerHTML = '<ol start="6"><li>Six</li><li value="10">Ten</li></ol><ol type="i" start="6"><li>Roman</li></ol>';
  materializeOrderedListMarkers(root);
  expect(Array.from(root.querySelectorAll('[data-pdf-list-marker]')).map(n => n.textContent)).toEqual(['6.', '10.', 'vi.']);
  materializeOrderedListMarkers(root);
  expect(root.querySelectorAll('[data-pdf-list-marker]')).toHaveLength(3);
});