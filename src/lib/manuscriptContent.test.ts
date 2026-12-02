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
});