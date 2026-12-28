import { describe, expect, it } from 'vitest';
import { preserveManuscriptBlocks } from '../../supabase/functions/_shared/manuscriptContent';

const meta = {title:'Study',abstract:'First abstract paragraph. Second abstract paragraph.',keywords:['Physics','Energy'],authors:[{name:'A. Author',designation:'University'}]};
const p = (text: string) => ({kind:'paragraph',text});
const h = (text: string) => ({kind:'heading',text});
const preserve = (blocks: ReturnType<typeof p>[]) => preserveManuscriptBlocks(blocks,meta,b=>b.text);
describe('complete manuscript preservation', () => {
  it('keeps unheaded body paragraphs after keywords, before Introduction, and the entire ending', () => {
    const body=[p('Important opening without a heading.'),h('Introduction'),p('Body'),h('References'),...Array.from({length:105},(_,i)=>p(`Reference ${i+1}`)),h('Unusual final section'),p('Final content')];
    expect(preserve([h('Study'),p('A. Author'),p('University'),h('Abstract'),p('First abstract paragraph.'),p('Second abstract paragraph.'),p('Keywords: Physics, Energy'),...body])).toEqual(body);
  });
  it('never removes unknown front matter or a later Abstract section', () => {
    const blocks=[p('Unknown source text'),h('Abstract'),p('Keep this section'),h('References'),p('Tail')];
    expect(preserve(blocks)).toEqual(blocks);
  });
  it('keeps equation and figure blocks and everything following them', () => {
    const blocks=[{kind:'image',text:'IMG_1'},p('[[WWMATH:0]]'),h('Abstract'),p('Later content')];
    expect(preserve(blocks)).toEqual(blocks);
  });
  it('does not drop an abstract that metadata only partially copied', () => {
    const block=p('First abstract paragraph. Second abstract paragraph. Additional source sentence.');
    expect(preserve([h('Abstract'),block,h('Introduction')])).toEqual([block,h('Introduction')]);
  });
  it('removes a differently worded title block above a proven abstract (ART-2026-0596)', () => {
    const abstract='Road infrastructure quality plays a major role in promoting road-user safety through the provision of functional, accessible and reliable transport facilities. This study examined road infrastructure quality in Ibadan.';
    const m={title:'Road Infrastructure Quality',abstract,keywords:['Road infrastructure quality','road safety performance','Ibadan'],authors:[
      {name:'OMOLOLA MADOH GEGELESO',designation:'LADOKE AKINTOLA UNIVERSITY OF TECHNOLOGY, OGBOMOSO'},
      {name:'VICTOR OYAWALE',designation:'Nigeria Maritime University, Okerenkoko, Warri, Delta State, Nigeria'}]};
    const intro=p('Road infrastructure constitutes a fundamental determinant of transportation efficiency.');
    const contact=p('omgegeleso71@lautech.edu.ng, +234 806 742 6730');
    const blocks=[p('Omolola Madoh Gegeleso1, Victor Oyawale2'),
      p('1 Department of Transport Management, Ladoke Akintola University of Technology, Ogbomoso, Oyo State, Nigeria https://orcid.org/0000-0003-1527-5341'),
      p('2 Department of Port Management, Nigeria Maritime University, Okerenkoko, Warri, Delta State, Nigeria'),
      contact,h('Abstract'),p(abstract),
      p('Keywords: Road infrastructure quality, road safety performance, Ibadan.'),h('Introduction'),intro];
    expect(preserveManuscriptBlocks(blocks,m,b=>b.text)).toEqual([contact,h('Introduction'),intro]);
  });
  it('keeps unknown text above a proven abstract', () => {
    const note=p('This paper was presented at the annual meeting and revised afterwards for publication here.');
    const abs=p('First abstract paragraph. Second abstract paragraph.');
    expect(preserve([note,h('Abstract'),abs,h('Introduction')])).toEqual([note,h('Introduction')]);
  });
});
