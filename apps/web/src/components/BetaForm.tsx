import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { emitErgoCelebration } from '../lib/ergoMotion';

interface Props {
  idPrefix: string;
  joined: boolean;
  waitlistCount: number;
  onSuccess: (count: number) => void;
}

export function BetaForm({ idPrefix, joined, waitlistCount, onSuccess }: Props) {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [pending, setPending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (joined || pending) return;
    setPending(true);
    setStatusMsg(null);
    try {
      const res = await api.joinWaitlist({ email, website });
      if (res.accepted) {
        onSuccess(res.waitlistCount);
        emitErgoCelebration('waitlist');
        setStatusMsg({
          text: res.alreadyJoined
            ? 'You are already on the early access list.'
            : 'Spot confirmed. Signed waitlist commitment saved.',
          isError: false,
        });
        setEmail('');
      }
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Unable to save signup right now.',
        isError: true,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="beta-form" onSubmit={handleSubmit} noValidate>
      <label className="beta-label" htmlFor={`${idPrefix}-email`}>
        Request early market desk access
      </label>
      <div className="beta-input-row">
        <input
          id={`${idPrefix}-email`}
          name="email"
          type="email"
          autoComplete="email"
          required
          disabled={joined || pending}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={joined ? 'You are on the list' : 'you@company.com'}
        />
        <input
          className="beta-trap"
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          aria-hidden="true"
        />
        <button className="primary-pill-btn" type="submit" disabled={joined || pending}>
          {joined ? 'On the list' : pending ? 'Saving...' : 'Join beta ↗'}
        </button>
      </div>
      {statusMsg && (
        <p className={`beta-status ${statusMsg.isError ? 'is-error' : ''}`} role="status">
          {statusMsg.text}
        </p>
      )}
      {!statusMsg && waitlistCount > 0 && (
        <p className="beta-status" style={{ color: 'var(--muted)' }}>
          {waitlistCount} team {waitlistCount === 1 ? 'member' : 'members'} registered locally.
        </p>
      )}
    </form>
  );
}
