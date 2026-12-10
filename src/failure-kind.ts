/**
 * What kind of failure a send or a start hit, so a caller can act on it without reading the
 * engine's words: `limit` (the account refused the turn: 429, usage or rate limit, quota),
 * `engineBackoff` (the circuit breaker holds the engine after failed starts), `sessionsFull`
 * (no session slot free). Set as `kind` on a thrown Error and as `errorKind` on a resolved
 * SendResult; the shapes themselves are unchanged (callers rely on rejections).
 */
export type FailureKind = 'limit' | 'engineBackoff' | 'sessionsFull';

// Claude: "You've hit your limit", "usage limit reached", a 429; Codex: `usage_limit_reached`, codex-app
// `usageLimitExceeded`; agy: RESOURCE_EXHAUSTED / quota.
const LIMIT_RE =
  /\b429\b|too many requests|usage_limit_reached|usageLimitExceeded|rate.?limit|usage limit|quota|resource.?exhausted|hit your [^\n]{0,40}\b(?:limit|budget)\b/i;

/** `limit` when an engine's error text says the account refused the turn. */
export function limitKind(text: string | undefined): FailureKind | undefined {
  return text && LIMIT_RE.test(text) ? 'limit' : undefined;
}

/** The same error, with `kind` set (a kind already there is kept). */
export function withKind<E>(err: E, kind: FailureKind | undefined): E {
  if (kind && err instanceof Error && !(err as Error & { kind?: FailureKind }).kind) {
    (err as Error & { kind?: FailureKind }).kind = kind;
  }
  return err;
}
