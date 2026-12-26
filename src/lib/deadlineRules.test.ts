import { describe, expect, it } from 'vitest';
import { galleyAction, inactivityAction, parseDeadlinePolicy } from '../../supabase/functions/_shared/deadlineRules';

const now = new Date('2026-12-26T12:00:00Z');
const policy = { months: 2, graceDays: 2 };

describe('inactive article rule', () => {
  it('warns an article older than 2 months that still waits on the author', () => {
    expect(inactivityAction({ status: 'pending_fee', submission_date: '2026-10-20T00:00:00Z' }, now, policy)).toBe('warn');
    expect(inactivityAction({ status: 'revision_requested', submission_date: '2026-09-01T00:00:00Z' }, now, policy)).toBe('warn');
    expect(inactivityAction({ status: 'free', submission_date: '2026-09-01T00:00:00Z' }, now, policy)).toBe('warn');
  });

  it('leaves newer articles and other stages alone', () => {
    expect(inactivityAction({ status: 'pending_fee', submission_date: '2026-11-20T00:00:00Z' }, now, policy)).toBe('none');
    expect(inactivityAction({ status: 'published', submission_date: '2026-01-01T00:00:00Z' }, now, policy)).toBe('none');
    expect(inactivityAction({ status: 'free', doi_paid: true, submission_date: '2026-01-01T00:00:00Z' }, now, policy)).toBe('none');
    expect(inactivityAction({ status: 'pending_fee', automation_paused: true, submission_date: '2026-01-01T00:00:00Z' }, now, policy)).toBe('none');
  });

  it('rejects only after 2 days without a response', () => {
    const base = { status: 'pending_fee', inactivity_warning_status: 'pending_fee', submission_date: '2026-01-01T00:00:00Z' };
    expect(inactivityAction({ ...base, inactivity_warning_sent_at: '2026-12-25T12:00:00Z' }, now, policy)).toBe('none');
    expect(inactivityAction({ ...base, inactivity_warning_sent_at: '2026-12-24T12:00:00Z' }, now, policy)).toBe('reject');
  });

  it('treats a stage change or a promised fee date as a response', () => {
    const sent = { inactivity_warning_sent_at: '2026-12-20T00:00:00Z', inactivity_warning_status: 'pending_fee' };
    expect(inactivityAction({ ...sent, status: 'paid' }, now, policy)).toBe('clear');
    expect(inactivityAction({ ...sent, status: 'pending_fee', fee_promise_date: '2026-12-30' }, now, policy)).toBe('none');
  });

  it('keeps the inactive rule off unless it is explicitly enabled', () => {
    expect(parseDeadlinePolicy(null)).toEqual({ inactiveEnabled: false, galleyEnabled: true, months: 2, graceDays: 2 });
    expect(parseDeadlinePolicy('{"inactiveEnabled":true,"months":3}').inactiveEnabled).toBe(true);
  });
});

describe('galley proof rule', () => {
  const sent = '2026-12-24T12:00:00Z';
  it('reminds every day after the proof is sent', () => {
    const a = { galley_proof_sent_at: sent, galley_proof_deadline: '2026-12-28T12:00:00Z' };
    expect(galleyAction(a, new Date('2026-12-25T11:00:00Z'))).toBe('none');
    expect(galleyAction(a, new Date('2026-12-25T12:00:00Z'))).toBe('remind');
    expect(galleyAction({ ...a, galley_last_reminder_at: '2026-12-25T12:00:00Z' }, new Date('2026-12-26T11:00:00Z'))).toBe('none');
    expect(galleyAction({ ...a, galley_last_reminder_at: '2026-12-25T12:00:00Z' }, new Date('2026-12-26T12:30:00Z'))).toBe('remind');
  });

  it('counts the proof as approved once the deadline is reached', () => {
    expect(galleyAction({ galley_proof_sent_at: sent, galley_proof_deadline: '2026-12-26T12:00:00Z' }, now)).toBe('approve');
  });

  it('after an extension sends one reminder only, on the last date', () => {
    const a = { galley_proof_sent_at: sent, galley_proof_deadline: '2026-12-30T18:29:00Z', galley_deadline_extended_at: '2026-12-25T00:00:00Z' };
    expect(galleyAction(a, new Date('2026-12-27T12:00:00Z'))).toBe('none');
    expect(galleyAction(a, new Date('2026-12-30T02:00:00Z'))).toBe('remind');
    expect(galleyAction({ ...a, galley_last_reminder_at: '2026-12-30T02:00:00Z' }, new Date('2026-12-30T10:00:00Z'))).toBe('none');
    expect(galleyAction(a, new Date('2026-12-30T18:29:00Z'))).toBe('approve');
  });
});
