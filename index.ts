import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Attempt, BYTES_PER_TOKEN } from "./src/core/attempt.ts";
import { isPositive } from "./src/core/sampling.ts";
import {
  emptyStats,
  recordCompletion,
  type Completion,
  type Stats,
} from "./src/core/stats.ts";
import { buildSnapshot, type Snapshot } from "./src/core/view.ts";
import { renderReport } from "./src/ui/report.ts";
import { renderStatus } from "./src/ui/status.ts";

const STATUS_KEY = "token-speed";
const REFRESH_MS = 100;
const encoder = new TextEncoder();

const bytesOf = (text: string): number => encoder.encode(text).byteLength;

/**
 * In-memory throughput and latency monitor for the current session.
 *
 * The extension only reads Pi's event stream and writes a footer status; it
 * never sends model requests and never persists anything.
 */
export default function tokenSpeed(pi: ExtensionAPI): void {
  let attempt: Attempt | undefined;
  let last: Completion | undefined;
  let stats: Stats = emptyStats();
  let turnActive = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastStatus: string | undefined;

  const now = (): number => performance.now();

  const snapshot = (): Snapshot => {
    const at = now();
    return buildSnapshot({
      now: at,
      ...(attempt === undefined ? {} : { live: attempt.observation(at) }),
      ...(last === undefined ? {} : { last }),
      stats,
    });
  };

  const stopTimer = (): void => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const clearStatus = (ctx: ExtensionContext): void => {
    if (ctx.hasUI && lastStatus !== undefined) {
      ctx.ui.setStatus(STATUS_KEY, undefined);
      lastStatus = undefined;
    }
  };

  const render = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI) return;
    const status = renderStatus(ctx.ui.theme, snapshot());
    if (status === undefined) {
      clearStatus(ctx);
      return;
    }
    if (status !== lastStatus) {
      ctx.ui.setStatus(STATUS_KEY, status);
      lastStatus = status;
    }
  };

  const startTimer = (ctx: ExtensionContext): void => {
    if (timer !== undefined || !ctx.hasUI) return;
    timer = setInterval(() => render(ctx), REFRESH_MS);
    timer.unref();
  };

  const begin = (ctx: ExtensionContext): void => {
    stopTimer();
    attempt = ctx.hasUI ? new Attempt(now()) : undefined;
    if (attempt !== undefined) startTimer(ctx);
    render(ctx);
  };

  const reset = (_event: unknown, ctx: ExtensionContext): void => {
    stopTimer();
    attempt = undefined;
    last = undefined;
    stats = emptyStats();
    turnActive = false;
    clearStatus(ctx);
  };

  pi.on("session_start", reset);
  pi.on("session_tree", reset);

  pi.on("turn_start", (_event, ctx) => {
    turnActive = true;
    begin(ctx);
  });

  // Closer to the actual request than turn_start. Background requests such as
  // compaction run without an active turn and must not reset the metrics.
  pi.on("before_provider_request", (_event, ctx) => {
    if (turnActive) begin(ctx);
  });

  pi.on("message_update", (event, ctx) => {
    const current = attempt;
    if (current === undefined || !ctx.hasUI) return;
    if (event.message.role !== "assistant") return;
    const update = event.assistantMessageEvent;
    const at = now();
    switch (update.type) {
      case "text_delta":
        current.delta(at, bytesOf(update.delta), update.contentIndex, "text");
        break;
      case "thinking_delta":
        current.delta(at, bytesOf(update.delta), update.contentIndex, "thinking");
        break;
      case "toolcall_delta":
        current.delta(at, bytesOf(update.delta), update.contentIndex, "tool");
        break;
      case "toolcall_start": {
        const block = event.message.content[update.contentIndex];
        if (block?.type !== "toolCall") return;
        const initial = Object.keys(block.arguments).length > 0 ? JSON.stringify(block.arguments) : "";
        current.completeBlock(at, update.contentIndex, bytesOf(block.name + initial), "tool");
        break;
      }
      case "text_end":
        current.completeBlock(at, update.contentIndex, bytesOf(update.content), "text");
        break;
      case "thinking_end":
        current.completeBlock(at, update.contentIndex, bytesOf(update.content), "thinking");
        break;
      case "toolcall_end":
        current.completeBlock(
          at,
          update.contentIndex,
          bytesOf(update.toolCall.name + JSON.stringify(update.toolCall.arguments)),
          "tool",
        );
        break;
      default:
        return;
    }
    render(ctx);
  });

  pi.on("message_end", (event, ctx) => {
    if (attempt === undefined || event.message.role !== "assistant") return;
    const current = attempt;
    const message = event.message;
    attempt = undefined;
    stopTimer();
    const at = now();
    const completed =
      message.stopReason === "stop" || message.stopReason === "length" || message.stopReason === "toolUse";
    if (completed) {
      const completion = complete(current, message.usage?.output, message.usage?.reasoning, at);
      if (completion !== undefined) {
        last = completion;
        recordCompletion(stats, completion);
      }
    }
    render(ctx);
  });

  const endTurn = (_event: unknown, ctx: ExtensionContext): void => {
    turnActive = false;
    stopTimer();
    attempt = undefined;
    render(ctx);
  };
  pi.on("turn_end", endTurn);
  pi.on("agent_end", endTurn);

  pi.on("session_shutdown", (_event, ctx) => {
    turnActive = false;
    stopTimer();
    attempt = undefined;
    clearStatus(ctx);
  });

  pi.registerCommand("token-speed", {
    description: "Show token throughput and latency details for this session",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("Token speed details are available in the interactive UI.", "info");
        return;
      }
      const data = snapshot();
      await ctx.ui.custom<void>((_tui, theme, keybindings, done) => ({
        render: (width: number) => renderReport(data, theme, width),
        invalidate: () => {},
        handleInput: (input: string) => {
          if (
            keybindings.matches(input, "tui.select.cancel") ||
            input === "q" ||
            input === "\r" ||
            input === "\n"
          ) {
            done();
          }
        },
      }));
    },
  });
}

/** A shorter observable generation span is too noisy to report on its own. */
const MIN_GENERATION_SPAN_MS = 250;

/**
 * Speed for the observable generation phase, with a fallback to the full
 * request duration when reasoning tokens were hidden or output arrived in one
 * buffered batch. Provider usage already includes reasoning tokens, so it is
 * used as-is; the byte estimate is only a fallback and keeps its marker.
 */
function complete(
  current: Attempt,
  usageOutput: number | undefined,
  usageReasoning: number | undefined,
  at: number,
): Completion | undefined {
  if (!current.hasOutput()) return undefined;
  const durationMs = at - current.startedAt;
  if (!(durationMs > 0)) return undefined;

  const official = isPositive(usageOutput) ? usageOutput : undefined;
  const outputTokens = official ?? current.tokenEstimate;
  if (!(outputTokens > 0)) return undefined;

  const reasoning = isPositive(usageReasoning) ? usageReasoning : 0;
  const visibleThinkingTokens = current.thinkingBytes / BYTES_PER_TOKEN;
  const reasoningVisible = reasoning === 0 || visibleThinkingTokens * 2 >= reasoning;
  const deliveryMs =
    current.firstTokenAt === undefined || current.lastOutputAt === undefined
      ? 0
      : Math.max(current.lastOutputAt - current.firstTokenAt, 0);
  const useGeneration = reasoningVisible && deliveryMs >= MIN_GENERATION_SPAN_MS;
  const spanMs = useGeneration ? deliveryMs : durationMs;
  const ttftMs = current.firstTokenAt === undefined ? undefined : Math.max(current.firstTokenAt - current.startedAt, 0);
  return {
    at,
    tps: (outputTokens * 1_000) / spanMs,
    requestTps: (outputTokens * 1_000) / durationMs,
    estimated: official === undefined,
    spanKind: useGeneration ? "generation" : "request",
    outputTokens,
    durationMs,
    spanMs,
    ...(ttftMs === undefined ? {} : { ttftMs }),
  };
}
