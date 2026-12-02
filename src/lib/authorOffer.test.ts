import { describe, expect, it } from 'vitest';
import { emptyAuthorOffer, offerDismissalKey, parseAuthorOffer, safeOfferLink, shouldShowAuthorOffer } from './authorOffer';
const offer={...emptyAuthorOffer,enabled:true,imageUrl:'https://example.org/offer.png',buttons:[{label:'View offer',url:'/author/cart'}]};
describe('author login offers',()=>{
  it('shows active image offers to authors, not admins or guests',()=>{
    expect(shouldShowAuthorOffer('author',offer,false)).toBe(true);
    expect(shouldShowAuthorOffer('admin',offer,false)).toBe(false);
    expect(shouldShowAuthorOffer(null,offer,false)).toBe(false);
  });
  it('honors close for the current login and permits the next login',()=>{
    expect(shouldShowAuthorOffer('author',offer,true)).toBe(false);
    expect(offerDismissalKey('a','login1','v1')).not.toBe(offerDismissalKey('a','login2','v1'));
  });
  it('does not show disabled or invalid offers and permits image-only offers',()=>{
    expect(shouldShowAuthorOffer('author',emptyAuthorOffer,false)).toBe(false);
    expect(parseAuthorOffer(JSON.stringify({...offer,imageUrl:''}))).toBeNull();
    expect(parseAuthorOffer(JSON.stringify({...offer,buttons:[]}))?.buttons).toEqual([]);
  });
  it('allows configured app and HTTPS buttons but rejects unsafe destinations',()=>{
    expect(safeOfferLink('/author/cart')).toBe(true);
    expect(safeOfferLink('https://wwjmrd.com/offer')).toBe(true);
    for(const value of ['javascript:alert(1)','//evil.test','/\\evil.test','https://user:pass@evil.test','data:text/html,a']) expect(safeOfferLink(value)).toBe(false);
    expect(parseAuthorOffer(JSON.stringify({...offer,buttons:[{label:'Bad',url:'javascript:alert(1)'}]}))).toBeNull();
  });
});