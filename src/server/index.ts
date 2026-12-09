import { routeAgentRequest } from "agents";
import { signSession, verifySession, verifyTurnstile } from "./auth";

export { SupportAgent } from "./agent";

function allowedOrigins(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

/** API calls must come from the widget page itself (same origin as this Worker). */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

async function checkAgentAccess(request: Request, env: Env, name: string): Promise<Response | void> {
  const token = new URL(request.url).searchParams.get("token");
  if (!(await verifySession(env.SESSION_SECRET, token, name))) {
    return new Response("Unauthorized", { status: 401 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Widget page (dist/widget.html): only frameable by the sites listed in ALLOWED_ORIGINS.
    if (url.pathname === "/widget") {
      const page = await env.ASSETS.fetch(request);
      const res = new Response(page.body, page);
      res.headers.set(
        "content-security-policy",
        `frame-ancestors ${allowedOrigins(env).join(" ") || "'none'"}`
      );
      res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
      return res;
    }

    if (url.pathname === "/api/config" && request.method === "GET") {
      return json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY, brandName: env.BRAND_NAME });
    }

    // Start a conversation: Turnstile check, per-IP rate limit, then a signed token.
    if (url.pathname === "/api/session" && request.method === "POST") {
      if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
      const ip = request.headers.get("cf-connecting-ip");
      const { success } = await env.SESSION_LIMITER.limit({ key: ip ?? "unknown" });
      if (!success) return json({ error: "rate_limited" }, 429);

      let body: { turnstileToken?: unknown };
      try {
        body = await request.json();
      } catch {
        return json({ error: "bad_request" }, 400);
      }
      const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
      if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, turnstileToken, ip))) {
        return json({ error: "turnstile_failed" }, 403);
      }
      const conversationId = crypto.randomUUID();
      const { token, expiresAt } = await signSession(env.SESSION_SECRET, conversationId);
      return json({ conversationId, token, expiresAt });
    }

    // Agent WebSocket + HTTP routes: /agents/support-agent/<conversationId>?token=...
    if (url.pathname.startsWith("/agents/")) {
      const res = await routeAgentRequest(request, env, {
        onBeforeConnect: (req, route) => {
          if (!isSameOrigin(req)) return new Response("Forbidden", { status: 403 });
          return checkAgentAccess(req, env, route.name);
        },
        onBeforeRequest: (req, route) => checkAgentAccess(req, env, route.name)
      });
      return res ?? new Response("Not found", { status: 404 });
    }

    return new Response("Not found", { status: 404 });
  }
} satisfies ExportedHandler<Env>;
