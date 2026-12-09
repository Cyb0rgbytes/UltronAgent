// Short-lived signed tokens that tie a browser to one conversation.
// Format: <conversationId>.<expiresAtSeconds>.<base64url HMAC-SHA256>

const encoder = new TextEncoder();
export const SESSION_TTL_SECONDS = 24 * 60 * 60;

function toBase64Url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const CONVERSATION_ID = /^[a-z0-9-]{36}$/;

export async function signSession(
  secret: string,
  conversationId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<{ token: string; expiresAt: number }> {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  const expiresAt = nowSeconds + SESSION_TTL_SECONDS;
  const payload = `${conversationId}.${expiresAt}`;
  return { token: `${payload}.${await hmac(secret, payload)}`, expiresAt };
}

/** Returns true only if the token is valid, unexpired, and issued for this conversation. */
export async function verifySession(
  secret: string,
  token: string | null,
  conversationId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!secret || !token || !CONVERSATION_ID.test(conversationId)) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [id, exp, sig] = parts;
  if (id !== conversationId) return false;
  const expiresAt = Number(exp);
  if (!Number.isInteger(expiresAt) || expiresAt < nowSeconds) return false;
  return timingSafeEqual(sig, await hmac(secret, `${id}.${exp}`));
}

/** Server-side Turnstile check. https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ */
export async function verifyTurnstile(
  secret: string,
  token: string,
  ip: string | null
): Promise<boolean> {
  if (!token || token.length > 2048) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (err) {
    console.error("Turnstile verification failed", err);
    return false;
  }
}
