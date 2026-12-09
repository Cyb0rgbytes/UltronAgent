import { useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { detectLang, strings, type Lang } from "./i18n";
import { clearSession, loadSession, SessionError, startSession, type Session } from "./session";
import { loadTurnstile } from "./turnstile";

type Config = { turnstileSiteKey: string; brandName: string };

function closeWidget() {
  window.parent.postMessage({ type: "ultron:close" }, "*");
}

export function App() {
  const [lang] = useState<Lang>(detectLang);
  const t = strings[lang];
  const [config, setConfig] = useState<Config | null>(null);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json() as Promise<Config>)
      .then(setConfig)
      .catch(() => setError(t.verifyFailed));
  }, [t]);

  return (
    <div className="chat">
      <header className="chat-header">
        <div>
          <div className="chat-title">{config?.brandName ? `${config.brandName}` : t.title}</div>
          <div className="chat-subtitle">{t.subtitle}</div>
        </div>
        <button className="icon-button" onClick={closeWidget} aria-label={t.close}>
          ✕
        </button>
      </header>
      {error ? (
        <div className="notice">{error}</div>
      ) : session ? (
        <Conversation
          session={session}
          lang={lang}
          onExpired={() => {
            clearSession();
            setSession(null);
          }}
        />
      ) : config ? (
        <Verify
          siteKey={config.turnstileSiteKey}
          lang={lang}
          onSession={setSession}
          onError={setError}
        />
      ) : (
        <div className="notice">{t.connecting}</div>
      )}
    </div>
  );
}

function Verify(props: {
  siteKey: string;
  lang: Lang;
  onSession: (s: Session) => void;
  onError: (msg: string) => void;
}) {
  const t = strings[props.lang];
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let widgetId: string | undefined;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        widgetId = window.turnstile.render(ref.current, {
          sitekey: props.siteKey,
          appearance: "interaction-only",
          language: props.lang,
          callback: (token) => {
            startSession(token)
              .then(props.onSession)
              .catch((err) =>
                props.onError(
                  err instanceof SessionError && err.code === "rate_limited" ? t.rateLimited : t.verifyFailed
                )
              );
          },
          "error-callback": () => props.onError(t.verifyFailed)
        });
      })
      .catch(() => props.onError(t.verifyFailed));
    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.siteKey]);

  return (
    <div className="notice">
      <div ref={ref} />
      <div>{t.verifying}</div>
    </div>
  );
}

function Conversation(props: { session: Session; lang: Lang; onExpired: () => void }) {
  const t = strings[props.lang];
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const agent = useAgent({
    agent: "SupportAgent",
    name: props.session.conversationId,
    query: { token: props.session.token },
    onConnectionError: () => {
      // Token expired or rejected: start a fresh, verified session.
      if (props.session.expiresAt * 1000 <= Date.now()) props.onExpired();
    }
  });
  const { messages, sendMessage, status } = useAgentChat({ agent });

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim().slice(0, 2000);
    if (!text || busy) return;
    sendMessage({ role: "user", parts: [{ type: "text", text }] });
    setInput("");
  }

  return (
    <>
      <div className="messages" ref={listRef} aria-live="polite">
        <div className="bubble bot" dir="auto">
          {t.greeting}
        </div>
        {messages.map((m) => {
          const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
          if (!text) return null;
          return (
            <div key={m.id} className={`bubble ${m.role === "user" ? "user" : "bot"}`} dir="auto">
              {text}
            </div>
          );
        })}
        {status === "submitted" && <div className="bubble bot typing">{t.thinking}</div>}
        {status === "error" && <div className="notice small">{t.error}</div>}
      </div>
      <form className="composer" onSubmit={submit}>
        <textarea
          value={input}
          dir="auto"
          rows={1}
          maxLength={2000}
          placeholder={t.placeholder}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) submit(e);
          }}
        />
        <button type="submit" disabled={busy || !input.trim()}>
          {t.send}
        </button>
      </form>
    </>
  );
}
