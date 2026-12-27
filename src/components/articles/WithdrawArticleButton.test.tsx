import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WithdrawArticleButton } from './WithdrawArticleButton';

vi.mock('./WithdrawArticleDialog', () => ({
  WithdrawArticleDialog: ({ open }: { open: boolean }) => open ? <div role="dialog" /> : null,
}));

const article = { id: 'article-id', title: 'Research', reference_number: 'ART-2026-0001', status: 'pending_fee' };

describe('admin-controlled withdrawal', () => {
  it.each(['submitted', 'pending_fee', 'paid', 'published', 'rejected'])('opens withdrawal for an enabled %s article without navigating the card', (status) => {
    const navigate = vi.fn();
    render(<div onClick={navigate}><WithdrawArticleButton article={{ ...article, status, allow_withdrawal: true }} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw Article' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([false, undefined])('does not offer withdrawal when permission is %s', (allow_withdrawal) => {
    render(<WithdrawArticleButton article={{ ...article, allow_withdrawal }} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('does not offer another withdrawal after the article is withdrawn', () => {
    render(<WithdrawArticleButton article={{ ...article, status: 'withdrawn', allow_withdrawal: true }} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});