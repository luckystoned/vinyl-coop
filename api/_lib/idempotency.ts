// api/_lib/idempotency.ts
//
// In-memory duplicate guard. The durable guarantee is the unique index on
// practice_logs.client_token; this map only short-circuits rapid double
// submits on a warm instance and covers demo mode, where there is no database.

const seenTokens = new Map<string, { timestamp: number; transitionId: string }>();
const TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function findStoredToken(clientToken: string): { transitionId: string } | null {
  const now = Date.now();
  for (const [token, data] of seenTokens.entries()) {
    if (now - data.timestamp > TOKEN_TTL_MS) {
      seenTokens.delete(token);
    }
  }
  const existing = seenTokens.get(clientToken);
  return existing ? { transitionId: existing.transitionId } : null;
}

/** Call only after the transition was actually saved, so a failed save can be retried. */
export function storeToken(clientToken: string, transitionId: string): void {
  seenTokens.set(clientToken, { timestamp: Date.now(), transitionId });
}
