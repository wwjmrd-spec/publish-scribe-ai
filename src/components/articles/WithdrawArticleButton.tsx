import React from 'react';
import { Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WithdrawArticleDialog } from './WithdrawArticleDialog';

interface WithdrawalArticle {
  id: string;
  title: string;
  reference_number: string;
  status: string | null;
  allow_withdrawal?: boolean;
}

export function WithdrawArticleButton({ article }: { article: WithdrawalArticle }) {
  const [open, setOpen] = React.useState(false);
  if (article.allow_withdrawal !== true || article.status === 'withdrawn') return null;

  return (
    <span onClick={(event) => event.stopPropagation()}>
      <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
        <Ban className="w-4 h-4 mr-1" /> Withdraw Article
      </Button>
      <WithdrawArticleDialog open={open} onOpenChange={setOpen} article={article} />
    </span>
  );
}