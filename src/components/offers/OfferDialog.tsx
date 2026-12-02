import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { AuthorOffer } from '@/lib/authorOffer';

export function OfferDialog({offer,open,onClose}:{offer:AuthorOffer;open:boolean;onClose:()=>void}) {
  return <Dialog open={open} onOpenChange={v=>{if(!v) onClose();}}>
    <DialogContent aria-describedby={undefined} className="glass-card-strong w-[calc(100%-2rem)] max-w-xl max-h-[90dvh] overflow-y-auto p-0 gap-0">
      <div className="border-b border-border px-5 py-4 pr-14"><DialogTitle className="text-lg break-words">{offer.title}</DialogTitle></div>
      <img src={offer.imageUrl} alt={offer.title} className="w-full max-h-[65dvh] object-contain" />
      {offer.buttons.length>0 && <div className="flex flex-wrap gap-3 p-4">
        {offer.buttons.map((button,i)=><Button key={i} asChild variant={i===0?'default':'outline'} className="h-auto min-h-10 flex-1 whitespace-normal break-words text-center">
          <a href={button.url} onClick={onClose} rel="noopener noreferrer">{button.label}</a>
        </Button>)}
      </div>}
    </DialogContent>
  </Dialog>;
}