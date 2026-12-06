export interface BridgeEvent {
  event: string;
  data: Record<string, unknown>;
  timestamp: string;
}

type BridgeListener = (ev: BridgeEvent) => void;

const orgSubscribers = new Map<string, Set<BridgeListener>>();

export function subscribeBridgeEvents(orgId: string, listener: BridgeListener): () => void {
  let listeners = orgSubscribers.get(orgId);
  if (!listeners) {
    listeners = new Set();
    orgSubscribers.set(orgId, listeners);
  }
  listeners.add(listener);

  return () => {
    const active = orgSubscribers.get(orgId);
    if (!active) return;
    active.delete(listener);
    if (active.size === 0) {
      orgSubscribers.delete(orgId);
    }
  };
}

export function publishBridgeEvent(orgId: string, event: string, data: Record<string, unknown>): void {
  const listeners = orgSubscribers.get(orgId);
  if (!listeners || listeners.size === 0) return;

  const payload: BridgeEvent = {
    event,
    data,
    timestamp: new Date().toISOString(),
  };

  for (const listener of [...listeners]) {
    try {
      listener(payload);
    } catch {
      // Ignore closed listener errors so writes never fail on stale SSE clients.
    }
  }
}
