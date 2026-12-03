import { useState } from 'react';
import type { ChannelRoom } from '../types';

interface Props {
  channels: ChannelRoom[];
  onNavigate?: (url: string) => void;
}

export function RoomsSection({ channels, onNavigate }: Props) {
  const [selectedId, setSelectedId] = useState(channels[0]?.id ?? '');
  const active = channels.find((c) => c.id === selectedId) ?? channels[0];
  if (!active) return null;

  return (
    <section className="rooms-section" aria-labelledby="rooms-heading">
      <div className="rooms-shell">
        <div>
          <div className="story-eyebrow">Private vaults &amp; LP rooms</div>
          <h2
            id="rooms-heading"
            style={{
              margin: '10px 0 8px',
              fontSize: 'clamp(24px, 3vw, 32px)',
              fontWeight: 400,
              letterSpacing: '-0.035em',
            }}
          >
            One agentic desk. Private vaults stay private.
          </h2>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--muted)' }}>
            Shared trade rooms and LP counterparty rooms never see private drawdown limits or treasury keys.
          </p>

          <div className="room-tabs" role="tablist" aria-label="Workspace channels">
            {channels.map((room) => (
              <button
                key={room.id}
                type="button"
                role="tab"
                className="room-tab"
                aria-selected={room.id === active.id}
                onClick={() => setSelectedId(room.id)}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{room.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{room.summary}</div>
                </div>
                <span className="room-badge">{room.visibility}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="room-transcript" role="tabpanel">
          <div key={active.id} className="room-transcript-inner">
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: 'var(--surface-raised)',
                border: '1px solid var(--line)',
                fontSize: 12,
                color: 'var(--muted-strong)',
              }}
            >
              {active.isolationNote}
            </div>

            {active.messages.map((msg) => (
              <div className="room-msg" key={msg.id}>
                <div className="room-msg-head">
                  <strong>
                    {msg.authorName} ({msg.authorHandle})
                  </strong>
                  <span>{msg.createdAt}</span>
                </div>
                <p className="room-msg-body">{msg.body}</p>
              </div>
            ))}

            {onNavigate && (
              <div className="section-deep-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    onNavigate(`/workspace?view=channels&channel=${encodeURIComponent(active.id)}`)
                  }
                >
                  Open Room in Workspace ↗
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
