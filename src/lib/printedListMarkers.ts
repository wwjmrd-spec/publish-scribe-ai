/** html2canvas can omit native list markers; render them as real text for PDF capture. */
export function materializeOrderedListMarkers(root: ParentNode): void {
  const roman = (n: number) => {
    if (n < 1 || n > 3999) return String(n);
    let text = '';
    for (const [value, symbol] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const) {
      while (n >= value) { text += symbol; n -= value; }
    }
    return text;
  };
  const alpha = (n: number) => {
    if (n < 1) return String(n);
    let text = '';
    while (n > 0) { n--; text = String.fromCharCode(65 + n % 26) + text; n = Math.floor(n / 26); }
    return text;
  };
  root.querySelectorAll('ol').forEach(list => {
    const el = list as HTMLOListElement;
    const items = Array.from(el.children).filter(n => n.tagName === 'LI') as HTMLElement[];
    const step = el.reversed ? -1 : 1;
    let number = el.hasAttribute('start') ? el.start : el.reversed ? items.length : 1;
    const style = el.ownerDocument.defaultView?.getComputedStyle(el).listStyleType;
    const type = style && style !== 'decimal' && style !== 'none' ? style : ({a:'lower-alpha',A:'upper-alpha',i:'lower-roman',I:'upper-roman'}[el.type] || 'decimal');
    items.forEach(item => {
      if (item.hasAttribute('value')) number = Number(item.getAttribute('value'));
      let label = /alpha|latin/.test(type) ? alpha(number) : /roman/.test(type) ? roman(number) : String(number);
      if (/lower/.test(type)) label = label.toLowerCase();
      if (type === 'decimal-leading-zero') label = label.padStart(2, '0');
      if (type !== 'none' && !item.querySelector(':scope > [data-pdf-list-marker]')) {
        const marker = el.ownerDocument.createElement('span');
        marker.setAttribute('data-pdf-list-marker', 'true');
        marker.textContent = `${label}.`;
        marker.style.cssText = 'position:absolute;right:calc(100% + 4px);top:0;white-space:nowrap;text-align:right;';
        item.style.position = 'relative';
        item.prepend(marker);
      }
      item.style.setProperty('list-style-type', 'none', 'important');
      number += step;
    });
  });
}