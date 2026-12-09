# Ultron support chatbot

An AI customer-support chat for your websites, running on Cloudflare. It answers visitors in English or Gulf Arabic using only your own service pages and FAQs, and collects contact details when someone needs a person. Human handoff to Messenger and WhatsApp is Phase 2.

## How it works
1. A site includes `embed.js`. It adds a chat button that opens the widget in an iframe.
2. The widget runs an invisible Turnstile check, then gets a signed token for a new conversation.
3. Each conversation is one Durable Object. It searches your knowledge base (Cloudflare AI Search) and answers with Claude through Cloudflare AI Gateway. Transcripts are saved in the Durable Object.

## One-time setup (Cloudflare dashboard)
1. **AI Search:** create an instance named `ultron-kb`. Upload your service pages and FAQs (Markdown, PDF or HTML) to its R2 bucket, or point it at your website. Put source files in `docs/knowledge-base/` so they're versioned.
2. **AI Gateway:** create a gateway (e.g. `ultron`). In its settings, turn on **rate limiting** and a **spend limit**. Copy its Anthropic endpoint, `https://gateway.ai.cloudflare.com/v1/<ACCOUNT_ID>/<GATEWAY_ID>/anthropic`, into `AI_GATEWAY_URL` in `wrangler.jsonc`. If you make the gateway authenticated, also set the `AI_GATEWAY_TOKEN` secret.
3. **Turnstile:** add a widget for your Worker's domain. Put the site key in `TURNSTILE_SITE_KEY` in `wrangler.jsonc`.
4. **Allowed sites:** set `ALLOWED_ORIGINS` to the sites that may embed the chat (e.g. `https://csecnix.com,https://www.csecnix.com`). Others are blocked by CSP.
5. **Worker secrets** (from your machine, after `npx wrangler login`):
   ```sh
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put TURNSTILE_SECRET_KEY
   npx wrangler secret put SESSION_SECRET      # openssl rand -hex 32
   ```

## GitHub deploys
Add two repository secrets (Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (a token with "Edit Cloudflare Workers" permission) and `CLOUDFLARE_ACCOUNT_ID`. Every pull request runs typecheck, tests and build. Every push to `main` deploys.

## Add the chat to a website
```html
<script src="https://ultron-agent.<your-subdomain>.workers.dev/embed.js" data-lang="ar" async></script>
```
`data-lang` is `en` or `ar` (optional; defaults to the visitor's browser language). `data-color` sets the button color.

## Local development
```sh
cp .dev.vars.example .dev.vars   # fill in values
npm install
npm run dev                      # http://localhost:8787/widget
```

## Model and cost
`MODEL` defaults to `claude-opus-5-5` at low effort, for the best Gulf Arabic. A typical answer costs roughly 1 to 3 US cents. For about 40 times lower cost, set `MODEL` to `claude-haiku-5-5`. Test Arabic answers before switching. See `docs/costs.md`.
