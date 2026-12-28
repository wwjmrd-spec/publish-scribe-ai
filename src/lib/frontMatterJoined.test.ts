import { describe, it, expect } from 'vitest';
import { preserveManuscriptBlocks } from '../../supabase/functions/_shared/manuscriptContent';

const abstract = 'This article reconsiders intercultural interaction in early modern Vietnam by shifting attention from circulation to meaning-making. While maritime exchange has been extensively examined, less attention has been paid to what imported objects did.';
const meta = {
  title: 'Material Mediation and Intercultural Meaning-Making: Japanese Porcelain in Early Modern Vietnam',
  abstract,
  keywords: ['Material culture', 'Intercultural interaction', 'Cultural mediation'],
  authors: [
    { name: 'Kim Nguyen Van', designation: 'University of Social Sciences and Humanities, Viet Nam National University, Vietnam' },
    { name: 'Anh Nguyen Thi Lan', designation: 'Hanoi University, Vietnam' },
  ],
};
const run = (texts: string[]) => preserveManuscriptBlocks(
  texts.map(text => ({ kind: 'paragraph', text })), meta, b => b.text).map(b => b.text);
const body = 'Histories of early modern Vietnam have largely been organized around political rupture, territorial division, and the consolidation of competing regimes. While such perspectives have clarified the institutional contours of the sixteenth and seventeenth centuries, a period marked by expanding regional connections within Southeast Asia and beyond.';

describe('joined author/affiliation lines (ART-2026-0584)', () => {
  it('prints authors, affiliations, abstract and keywords only on the first page', () => {
    expect(run([
      'Material Mediation and Intercultural Meaning-Making: Japanese Porcelain in Early Modern Vietnam',
      'Prof. Dr. Kim, Nguyen Van, University of Social Sciences and Humanities, Viet Nam National University, Vietnam',
      'Dr. Anh, Nguyen Thi Lan, Hanoi University, Vietnam',
      `Abstract: ${abstract}`,
      'Keywords: Material culture, Intercultural interaction, Cultural mediation',
      'Introduction', body,
    ])).toEqual(['Introduction', body]);
  });
  it('keeps a contact line but still removes the abstract after it', () => {
    const contact = 'Corresponding author: kim@example.edu';
    expect(run(['Kim Nguyen Van1, Anh Nguyen Thi Lan2', contact, 'Abstract', abstract, 'Key words', 'Material culture; Intercultural interaction', 'Introduction', body]))
      .toEqual([contact, 'Introduction', body]);
  });
  it('keeps an abstract paragraph the first page does not fully print', () => {
    const longer = `Abstract: ${abstract} One more source sentence about ceramics that the first page lacks entirely here.`;
    expect(run(['Dr. Anh, Nguyen Thi Lan, Hanoi University, Vietnam', longer, 'Introduction', body])).toEqual([longer, 'Introduction', body]);
  });
  it('never removes body text that follows the front matter', () => {
    const later = ['Introduction', body, 'Kim Nguyen Van, Hanoi University, Vietnam', 'Abstract: a later section that must stay.', 'Keywords: stay'];
    expect(run([`Abstract: ${abstract}`, ...later])).toEqual(later);
    expect(run(['Social Sciences', body])).toEqual(['Social Sciences', body]);
  });
});
