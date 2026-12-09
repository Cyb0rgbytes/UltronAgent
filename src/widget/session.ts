export type Session = { conversationId: string; token: string; expiresAt: number };

const KEY = "ultron-session";

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Session | null;
    if (s && s.expiresAt * 1000 > Date.now() + 60_000) return s;
  } catch {
    /* storage blocked or corrupt */
  }
  return null;
}

export function saveSession(s: Session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: the chat still works for this page view */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export class SessionError extends Error {
  constructor(public code: "turnstile_failed" | "rate_limited" | "network") {
    super(code);
  }
}

export async function startSession(turnstileToken: string): Promise<Session> {
  let res: Response;
  try {
    res = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turnstileToken })
    });
  } catch {
    throw new SessionError("network");
  }
  if (res.status === 429) throw new SessionError("rate_limited");
  if (!res.ok) throw new SessionError("turnstile_failed");
  const session = (await res.json()) as Session;
  saveSession(session);
  return session;
}
