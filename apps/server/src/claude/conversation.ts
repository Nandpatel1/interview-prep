import { query, type Options, type Query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { isolatedClaudeOptions } from './options.js';
import { classifyClaudeFailure, type ClaudeFailure } from './errors.js';

export interface TurnUsage {
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export interface ConversationEvents {
  onSessionId: (id: string) => void;
  onTextDelta: (text: string) => void;
  /** One per `send()`: the reply finished (or was interrupted, or failed). */
  onTurnEnd: (r: { usage: TurnUsage | null; failure: ClaudeFailure | null }) => void;
}

export interface ConversationConfig {
  systemPrompt: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
  resume?: string | null;
  mcpServers?: Options['mcpServers'];
  allowedTools?: string[];
  /** SDK hooks; only the interviewer check uses them (to read the effort a turn ran at). */
  hooks?: Options['hooks'];
}

/**
 * One long-lived Agent SDK session in streaming-input mode (F1.4, architecture §4.2).
 * The CLI process starts immediately (warm), and every `send()` reuses the cached prefix.
 */
export class ClaudeConversation {
  private q: Query | null = null;
  private waiting: ((m: SDKUserMessage) => void) | null = null;
  private backlog: SDKUserMessage[] = [];
  private closed = false;
  private sessionId: string | null;
  private lastError: string | undefined;
  /** Text blocks seen in the current turn (a tool call between two blocks needs a separator). */
  private textBlocks = 0;
  /** The model the API says answered this turn (recorded in usage instead of the one asked for). */
  private answeredBy: string | undefined;

  constructor(
    private readonly cfg: ConversationConfig,
    private readonly events: ConversationEvents,
  ) {
    this.sessionId = cfg.resume ?? null;
  }

  start(): void {
    if (this.q || this.closed) return;
    this.q = query({
      prompt: this.input(),
      options: {
        ...isolatedClaudeOptions(),
        model: this.cfg.model,
        effort: this.cfg.effort,
        systemPrompt: this.cfg.systemPrompt,
        includePartialMessages: true,
        ...(this.cfg.mcpServers ? { mcpServers: this.cfg.mcpServers } : {}),
        ...(this.cfg.allowedTools ? { allowedTools: this.cfg.allowedTools } : {}),
        ...(this.cfg.hooks ? { hooks: this.cfg.hooks } : {}),
        ...(this.sessionId ? { resume: this.sessionId } : {}),
      },
    });
    void this.pump(this.q);
  }

  /** Streaming input: yields candidate messages as they arrive. */
  private async *input(): AsyncGenerator<SDKUserMessage> {
    while (!this.closed) {
      const next = this.backlog.shift() ?? (await new Promise<SDKUserMessage>((r) => (this.waiting = r)));
      if (this.closed) return;
      yield next;
    }
  }

  send(text: string): void {
    this.start();
    const m: SDKUserMessage = {
      type: 'user',
      message: { role: 'user', content: text },
      parent_tool_use_id: null,
    };
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w(m);
    } else this.backlog.push(m);
  }

  async interrupt(): Promise<void> {
    await this.q?.interrupt().catch(() => {});
  }

  close(): void {
    this.closed = true;
    this.waiting?.({ type: 'user', message: { role: 'user', content: '' }, parent_tool_use_id: null });
    this.q?.close();
    this.q = null;
  }

  private async pump(q: Query) {
    try {
      for await (const msg of q) {
        if (msg.type === 'system' && msg.subtype === 'init') this.setSession(msg.session_id);
        else if (msg.type === 'stream_event') {
          const ev = msg.event;
          if (ev.type === 'content_block_start' && ev.content_block.type === 'text') {
            if (this.textBlocks++ > 0) this.events.onTextDelta('\n');
          } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta')
            this.events.onTextDelta(ev.delta.text);
        } else if (msg.type === 'assistant') {
          if (msg.error) this.lastError = msg.error;
          if (msg.message.model && !this.answeredBy) this.answeredBy = msg.message.model;
        } else if (msg.type === 'result') {
          this.setSession(msg.session_id);
          const u = msg.usage;
          const usage: TurnUsage = {
            model: this.answeredBy ?? this.cfg.model,
            input: u.input_tokens,
            cacheRead: u.cache_read_input_tokens,
            cacheWrite: u.cache_creation_input_tokens,
            output: u.output_tokens,
          };
          let failure: ClaudeFailure | null = null;
          if (msg.is_error || this.lastError) {
            const text = msg.subtype === 'success' ? msg.result : msg.errors.join('; ');
            failure = classifyClaudeFailure(this.lastError, text);
          }
          this.lastError = undefined;
          this.answeredBy = undefined;
          this.textBlocks = 0;
          this.events.onTurnEnd({ usage, failure });
        }
      }
    } catch (err) {
      if (!this.closed) {
        const text = err instanceof Error ? err.message : String(err);
        this.textBlocks = 0;
        this.answeredBy = undefined;
        this.events.onTurnEnd({ usage: null, failure: classifyClaudeFailure(this.lastError, text) });
      }
    } finally {
      // Process ended: the next send() starts a fresh one and resumes the same session.
      if (this.q === q) this.q = null;
    }
  }

  private setSession(id: string) {
    if (id && id !== this.sessionId) {
      this.sessionId = id;
      this.events.onSessionId(id);
    }
  }
}
