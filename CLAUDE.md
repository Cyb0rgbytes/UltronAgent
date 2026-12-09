# Ultron: custom support chatbot on Cloudflare

Website live chat with an AI first responder and human handoff, built on Cloudflare Workers and deployed from GitHub. Replaces paid chat agents (Fin, etc.). Must support English and Gulf Arabic (RTL). Human agents will work from Meta Messenger and WhatsApp (Phase 2).

## Layout
| Path | What |
|---|---|
| `src/server/index.ts` | Worker entry: `/api/config`, `/api/session` (Turnstile + signed token), `/widget` page with `frame-ancestors` CSP, `/agents/*` routing with token + origin checks |
| `src/server/agent.ts` | `SupportAgent` (AIChatAgent, one Durable Object per conversation). Manual Claude tool loop with the Anthropic SDK, streamed into the AI SDK UI message stream |
| `src/server/prompt.ts` | System prompt and the two tool definitions. Keep byte-stable (prompt caching) |
| `src/server/auth.ts` | HMAC session tokens, Turnstile siteverify |
| `src/widget/` | React chat page served at `/widget`, loaded in an iframe |
| `public/embed.js` | Tiny launcher script sites include; opens the iframe |
| `docs/` | Build plan, costs, knowledge-base source files |

## Conversation states
`bot` → `waiting_for_human` → `human` (and back to `bot` or `closed`).
- The bot never replies while the state is `waiting_for_human` or `human`.
- Phase 1: `request_human` records the request (name, contact, reason) in the conversation's `handoff_requests` table and keeps `mode: "bot"`. Phase 2 forwards it to Messenger/WhatsApp and switches the mode.
- State is server-only: `validateStateChange` rejects client updates.

## Security rules (non-negotiable)
- The bot has exactly two tools: `search_knowledge_base` and `request_human`. No web access, no actions, no shell.
- Treat every visitor message and every search result as untrusted input (prompt injection).
- Model history is stored server-side (`model_history` table) and replayed unchanged; never build it from client-sent messages beyond the latest user text.
- Turnstile before a session; signed per-conversation token on every agent request; same-origin check on WebSocket; rate limit per IP (sessions) and per conversation (messages); turn cap per conversation; daily spend cap in AI Gateway.
- Secrets only in Worker secrets / GitHub encrypted secrets. Never commit keys or `.dev.vars`.
- Dashboard auth (if built) via Cloudflare Access only. Do not build a custom login.
- Data retention: delete transcripts after 90 days (alarms/cron); support deletion requests. Must match the Messenger privacy notice. (Phase 2)

## Build order
1. MVP (this): widget, AI answers from docs, saved transcripts, guardrails, rate limits, RTL.
2. Handoff: Messenger + WhatsApp via Meta's official APIs, alerts, offline email, D1 contacts, retention.
3. Multi-client: per-client bot and knowledge base, per-client analytics.

## Commands
- `npm run dev` builds the widget and runs `wrangler dev` (AI Search needs `wrangler login` because its binding is remote).
- `npm run typecheck`, `npm test`, `npm run build`. Run `npm run types` after changing `wrangler.jsonc`.
- Deploys happen from GitHub Actions on push to `main`.
