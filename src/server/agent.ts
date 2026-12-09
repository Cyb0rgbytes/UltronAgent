import Anthropic from "@anthropic-ai/sdk";
import { AIChatAgent } from "@cloudflare/ai-chat";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { systemPrompt, tools } from "./prompt";

type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** Conversation states. The bot only replies in "bot". */
export type ConversationMode = "bot" | "waiting_for_human" | "human" | "closed";

export type SupportState = {
  mode: ConversationMode;
  userTurns: number;
  handoffRequested: boolean;
};

const MAX_MESSAGE_CHARS = 2000;
const MAX_TOOL_ROUNDS = 4;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const SearchInput = z.object({ query: z.string().min(1).max(300) });
const HumanInput = z.object({
  reason: z.string().min(1).max(500),
  name: z.string().min(1).max(120),
  contact: z.string().min(3).max(200)
});

const FALLBACK_TEXT = {
  en: "Sorry, I couldn't answer that just now. Please try again, or ask to speak with a person.",
  ar: "المعذرة، ما قدرت أجاوب الحين. حاول مرة ثانية، أو اطلب التواصل مع أحد من الفريق."
};
const LIMIT_TEXT = {
  en: "We've reached the limit for this chat. If you still need help, leave your name and email or WhatsApp number and our team will contact you.",
  ar: "وصلنا للحد الأقصى لهالمحادثة. إذا تحتاج مساعدة، اترك اسمك وإيميلك أو رقم الواتساب وبيتواصل معك الفريق."
};

function isArabic(text: string): boolean {
  return /[؀-ۿ]/.test(text);
}

/**
 * One Durable Object per website conversation.
 * Messages shown to the visitor are persisted by AIChatAgent. The exact Claude
 * message history (including thinking blocks) is kept in its own table so it can
 * be replayed unchanged on the next turn.
 */
export class SupportAgent extends AIChatAgent<Env, SupportState> {
  initialState: SupportState = { mode: "bot", userTurns: 0, handoffRequested: false };
  maxPersistedMessages = 300;

  /** Visitors can read state but never change it (mode, turn count). */
  validateStateChange(_next: SupportState, source: unknown) {
    if (source !== "server") throw new Error("State is read-only");
  }

  async onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS model_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS handoff_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      name TEXT NOT NULL,
      contact TEXT NOT NULL
    )`;
  }

  private loadHistory(): BetaMessageParam[] {
    return this.sql<{ message: string }>`SELECT message FROM model_history ORDER BY id`.map(
      (row) => JSON.parse(row.message) as BetaMessageParam
    );
  }

  private appendHistory(message: BetaMessageParam) {
    const json = JSON.stringify(message);
    this.sql`INSERT INTO model_history (message) VALUES (${json})`;
  }

  private latestUserText(): string {
    const last = [...this.messages].reverse().find((m) => m.role === "user");
    if (!last) return "";
    return last.parts
      .map((p) => (p.type === "text" ? p.text : ""))
      .join("\n")
      .trim()
      .slice(0, MAX_MESSAGE_CHARS);
  }

  private client(): Anthropic {
    return new Anthropic({
      apiKey: this.env.ANTHROPIC_API_KEY,
      // Route through Cloudflare AI Gateway when configured (logs, caching, spend limits).
      baseURL: this.env.AI_GATEWAY_URL || undefined,
      defaultHeaders: this.env.AI_GATEWAY_TOKEN
        ? { "cf-aig-authorization": `Bearer ${this.env.AI_GATEWAY_TOKEN}` }
        : undefined
    });
  }

  private async searchKnowledgeBase(query: string): Promise<string> {
    const result = await this.env.KB.search({
      query,
      ai_search_options: { retrieval: { max_num_results: 5 } }
    });
    if (!result.chunks.length) return "No matching documents found.";
    return result.chunks
      .map((c, i) => `[${i + 1}] Source: ${c.item.key}\n${c.text}`)
      .join("\n\n");
  }

  private recordHandoff(input: z.infer<typeof HumanInput>) {
    const now = new Date().toISOString();
    this.sql`INSERT INTO handoff_requests (created_at, reason, name, contact)
      VALUES (${now}, ${input.reason}, ${input.name}, ${input.contact})`;
    this.setState({ ...this.state, handoffRequested: true });
    // Phase 2 forwards this to Messenger / WhatsApp and switches mode to
    // "waiting_for_human". Until then the bot keeps helping after recording it.
    console.log(JSON.stringify({ event: "handoff_requested", conversation: this.name }));
  }

  private async runTool(block: Anthropic.Beta.Messages.BetaToolUseBlock): Promise<BetaToolResultBlockParam> {
    try {
      if (block.name === "search_knowledge_base") {
        const parsed = SearchInput.safeParse(block.input);
        if (!parsed.success) throw new Error("Invalid input");
        return { type: "tool_result", tool_use_id: block.id, content: await this.searchKnowledgeBase(parsed.data.query) };
      }
      if (block.name === "request_human") {
        const parsed = HumanInput.safeParse(block.input);
        if (!parsed.success) throw new Error("Invalid input: name, contact and reason are required");
        if (this.state.handoffRequested) {
          return { type: "tool_result", tool_use_id: block.id, content: "Already requested for this chat. The team will follow up." };
        }
        this.recordHandoff(parsed.data);
        return { type: "tool_result", tool_use_id: block.id, content: "Request recorded. The team will follow up." };
      }
      throw new Error(`Unknown tool: ${block.name}`);
    } catch (err) {
      return {
        type: "tool_result",
        tool_use_id: block.id,
        is_error: true,
        content: err instanceof Error ? err.message : "Tool failed"
      };
    }
  }

  async onChatMessage() {
    const userText = this.latestUserText();
    const arabic = isArabic(userText);

    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute: async ({ writer }) => {
          const say = (text: string) => {
            const id = crypto.randomUUID();
            writer.write({ type: "text-start", id });
            writer.write({ type: "text-delta", id, delta: text });
            writer.write({ type: "text-end", id });
          };

          // A person owns the chat: the bot stays quiet.
          if (this.state.mode !== "bot" || !userText) return;

          const { success } = await this.env.MESSAGE_LIMITER.limit({ key: this.name });
          const maxTurns = Number(this.env.MAX_USER_TURNS) || 30;
          if (!success || this.state.userTurns >= maxTurns) {
            say(arabic ? LIMIT_TEXT.ar : LIMIT_TEXT.en);
            return;
          }
          this.setState({ ...this.state, userTurns: this.state.userTurns + 1 });

          const history = this.loadHistory();
          const userMessage: BetaMessageParam = { role: "user", content: userText };
          history.push(userMessage);
          this.appendHistory(userMessage);

          const effort = (EFFORTS as readonly string[]).includes(this.env.EFFORT)
            ? (this.env.EFFORT as (typeof EFFORTS)[number])
            : "low";

          try {
            for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
              const stream = this.client().beta.messages.stream({
                model: this.env.MODEL || "claude-opus-5-5",
                max_tokens: 4000,
                betas: ["server-side-fallback-2026-07-01"],
                fallbacks: "default",
                output_config: { effort },
                cache_control: { type: "ephemeral" },
                system: systemPrompt(this.env.BRAND_NAME || "our company"),
                tools,
                messages: history
              });

              let textId: string | null = null;
              stream.on("text", (delta) => {
                if (!textId) {
                  textId = crypto.randomUUID();
                  writer.write({ type: "text-start", id: textId });
                }
                writer.write({ type: "text-delta", id: textId, delta });
              });
              const message = await stream.finalMessage();
              if (textId) writer.write({ type: "text-end", id: textId });

              const assistant: BetaMessageParam = {
                role: "assistant",
                content: message.content as BetaContentBlockParam[]
              };
              history.push(assistant);
              this.appendHistory(assistant);

              if (message.stop_reason === "refusal") {
                if (!textId) say(arabic ? FALLBACK_TEXT.ar : FALLBACK_TEXT.en);
                return;
              }
              const toolUses = message.content.filter(
                (b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use"
              );
              if (toolUses.length === 0) return;
              if (message.stop_reason !== "tool_use") {
                // e.g. max_tokens cut a tool call off: never run it, and keep history valid.
                this.repairHistoryTail();
                if (!textId) say(arabic ? FALLBACK_TEXT.ar : FALLBACK_TEXT.en);
                return;
              }

              const results = await Promise.all(toolUses.map((b) => this.runTool(b)));
              const toolMessage: BetaMessageParam = { role: "user", content: results };
              history.push(toolMessage);
              this.appendHistory(toolMessage);
            }
            // Ran out of tool rounds without a final answer.
            say(arabic ? FALLBACK_TEXT.ar : FALLBACK_TEXT.en);
          } catch (err) {
            if (err instanceof Anthropic.RateLimitError) {
              console.error("Claude rate limited", err.status);
            } else if (err instanceof Anthropic.APIError) {
              console.error("Claude API error", err.status, err.message);
            } else {
              console.error("Chat turn failed", err);
            }
            // Keep model history valid: it must not end on an unanswered tool call.
            this.repairHistoryTail();
            say(arabic ? FALLBACK_TEXT.ar : FALLBACK_TEXT.en);
          }
        }
      })
    });
  }

  /** If a turn failed midway, drop trailing entries so history ends on a complete exchange. */
  private repairHistoryTail() {
    const rows = this.sql<{ id: number; message: string }>`SELECT id, message FROM model_history ORDER BY id DESC LIMIT 3`;
    for (const row of rows) {
      const msg = JSON.parse(row.message) as BetaMessageParam;
      const endsCleanly =
        msg.role === "assistant" &&
        Array.isArray(msg.content) &&
        !msg.content.some((b) => b.type === "tool_use");
      if (endsCleanly) return;
      this.sql`DELETE FROM model_history WHERE id = ${row.id}`;
    }
  }
}
