import assert from "node:assert/strict";
import { test } from "node:test";
import tokenSpeed from "../index.ts";

function harness(t, hasUI = true) {
  let now = 0;
  const handlers = new Map();
  const timers = new Map();
  const statuses = [];
  const commands = new Map();
  const theme = {
    fg(color, text) {
      assert.ok(typeof color === "string" && color.length > 0);
      return text;
    },
    bold(text) {
      return text;
    },
  };
  const ctx = {
    hasUI,
    mode: "tui",
    ui: {
      theme,
      setStatus(key, text) {
        assert.equal(key, "token-speed");
        statuses.push(text);
      },
    },
  };
  t.mock.method(performance, "now", () => now);
  t.mock.method(globalThis, "setInterval", (callback, delay) => {
    assert.equal(delay, 100);
    const handle = { unref() {} };
    timers.set(handle, callback);
    return handle;
  });
  t.mock.method(globalThis, "clearInterval", (handle) => timers.delete(handle));
  tokenSpeed({
    on: (name, handler) => handlers.set(name, handler),
    registerCommand: (name, options) => commands.set(name, options),
  });

  const emit = (name, data = {}) => {
    const handler = handlers.get(name);
    assert.ok(handler, `missing handler for ${name}`);
    const result = handler({ type: name, ...data }, ctx);
    assert.equal(result, undefined, "metrics must not replace messages or provider payloads");
  };
  const message = (output = 0, stopReason = "stop", content = [], reasoning = 0) => ({
    role: "assistant",
    content,
    stopReason,
    usage: { output, reasoning, input: 100_000, cacheRead: 50_000, totalTokens: 150_000 + output },
  });
  const update = (type, fields = {}, content = []) =>
    emit("message_update", {
      message: message(0, "pending", content),
      assistantMessageEvent: { type, contentIndex: 0, ...fields },
    });
  const delta = (text, type = "text_delta", contentIndex = 0) =>
    update(type, { delta: text, contentIndex });

  return {
    timers,
    statuses,
    commands,
    ctx,
    theme,
    emit,
    update,
    delta,
    message,
    status: () => statuses.at(-1),
    advance(ms, tick = true) {
      now += ms;
      if (tick) for (const callback of timers.values()) callback();
    },
    begin() {
      emit("turn_start");
      emit("before_provider_request", { payload: {} });
    },
    end(output, reason = "stop", reasoning = 0) {
      emit("message_end", { message: message(output, reason, [], reasoning) });
    },
  };
}

test("moves from waiting to measuring to a completed rate without leaving a timer", (t) => {
  const h = harness(t);
  h.begin();
  assert.equal(h.status(), "◌ waiting 0ms");

  h.advance(1_000);
  assert.equal(h.status(), "◌ waiting 1.0s");

  h.delta("x".repeat(40));
  assert.equal(h.status(), "◌ measuring 0ms");

  h.advance(1_000);
  h.delta("x".repeat(40));
  assert.equal(h.status(), "◌ measuring 1.0s", "two samples are not enough");

  h.advance(1_000);
  h.delta("x".repeat(40));
  assert.equal(h.status(), "● ~10.0 t/s");

  h.end(100);
  assert.equal(h.status(), "✓ 50.0 t/s · AVG 50.0 t/s · TTFT 1.0s");
  assert.equal(h.timers.size, 0);
});

test("one or two deltas never publish a rate", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("x".repeat(4_000));
  h.advance(1_000, false);
  h.delta("x".repeat(4_000));
  assert.equal(h.status(), "◌ measuring 1.0s");
});

test("rejects a rate carried by one dominant buffered chunk", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("x".repeat(4_000));
  h.advance(600, false);
  h.delta("x".repeat(4));
  h.advance(100, false);
  h.delta("x".repeat(4));
  assert.equal(h.status(), "◌ measuring 500ms", "a single burst must not look like throughput");
});

test("different chunking of the same output gives the same rate", (t) => {
  const measure = (split) => {
    const h = harness(t);
    h.begin();
    h.delta("x".repeat(400));
    if (split) {
      h.advance(200, false);
      h.delta("x".repeat(40));
      h.advance(200, false);
      h.delta("x".repeat(40));
      h.advance(200, false);
      h.delta("x".repeat(40));
    } else {
      h.advance(300, false);
      h.delta("x".repeat(60));
      h.advance(300, false);
      h.delta("x".repeat(60));
    }
    return h.status();
  };
  assert.equal(measure(true), "● ~50.0 t/s");
  assert.equal(measure(false), measure(true));
});

test("slow sparse streams publish a rate from the long window", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("x".repeat(40));
  h.advance(2_000, false);
  h.delta("x".repeat(40));
  assert.equal(h.status(), "◌ measuring 2.0s");
  h.advance(2_000, false);
  h.delta("x".repeat(40));
  assert.equal(h.status(), "● ~5.00 t/s");
});

test("a long pause is shown as idle and the old rate is not resumed", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("x".repeat(400));
  h.advance(1_000, false);
  h.delta("x".repeat(40));
  h.advance(500, false);
  h.delta("x".repeat(40));
  assert.equal(h.status(), "● ~13.3 t/s");

  h.advance(2_000);
  assert.equal(h.status(), "◌ ~13.3 t/s · 2.0s idle");

  h.advance(10_000);
  assert.equal(h.status(), "◌ ~13.3 t/s · 12.0s idle");

  h.delta("x".repeat(40));
  assert.equal(h.status(), "◌ measuring 0ms", "fresh output must earn a new rate");
});

test("timer ticks without output do not decay the rate", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("x".repeat(400));
  h.advance(1_000, false);
  h.delta("x".repeat(40));
  h.advance(1_000, false);
  h.delta("x".repeat(40));
  const frozen = h.status();
  const count = h.statuses.length;
  for (let index = 0; index < 10; index++) h.advance(100);
  assert.equal(h.statuses.length, count);
  assert.equal(h.status(), frozen);
});

test("hidden reasoning falls back to the full request duration", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(10_000);
  h.delta("visible text");
  h.advance(2_000);
  h.end(1_200, "stop", 600);
  assert.equal(h.status(), "✓ ~100 t/s · AVG ~100 t/s · TTFT 10.0s");
});

test("visible reasoning still reports the generation span", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(10_000);
  h.delta("x".repeat(200), "thinking_delta");
  h.advance(1_000);
  h.delta("answer");
  h.advance(1_000);
  h.end(150, "stop", 100);
  assert.equal(h.status(), "✓ 150 t/s · AVG 150 t/s · TTFT 10.0s");
});

test("short replies report generation speed instead of request throughput", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(3_000);
  h.delta("x".repeat(120));
  h.advance(500);
  h.delta("x".repeat(120));
  h.advance(500);
  h.end(60);
  assert.equal(h.status(), "✓ 120 t/s · AVG 120 t/s · TTFT 3.0s");
});

test("session averages use the generation span of observable responses", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("first");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(100, "toolUse");
  h.emit("turn_end");
  h.advance(120_000);

  h.begin();
  h.advance(3_000);
  h.delta("second");
  h.advance(1_500);
  h.delta("more");
  h.advance(1_500);
  h.end(30);

  assert.equal(h.status(), "✓ 20.0 t/s · AVG 65.0 t/s · TTFT 2.0s");
});

test("TTFT starts at the provider hook and ignores empty block metadata", (t) => {
  const h = harness(t);
  h.emit("turn_start");
  h.advance(5_000);
  h.emit("before_provider_request");
  h.advance(1_000);
  h.update("text_start");
  h.update("thinking_start");
  h.delta("");
  h.advance(1_000);
  h.delta("reasoning", "thinking_delta");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(50);
  assert.equal(h.status(), "✓ 100 t/s · AVG 100 t/s · TTFT 2.0s");
});

test("turn timing is the fallback when a custom provider omits the request hook", (t) => {
  const h = harness(t);
  h.emit("turn_start");
  h.advance(500);
  h.delta("hello");
  h.advance(400);
  h.delta("more");
  h.advance(600);
  h.end(20);
  assert.equal(h.status(), "✓ 50.0 t/s · AVG 50.0 t/s · TTFT 500ms");
});

test("tool-only responses start TTFT at the tool name and count arguments once", (t) => {
  const h = harness(t);
  const toolCall = { type: "toolCall", id: "call-1", name: "bash", arguments: {} };
  h.begin();
  h.advance(500);
  h.update("toolcall_start", {}, [toolCall]);
  h.advance(500);
  h.delta('{"command":"pwd"}', "toolcall_delta");
  h.update("toolcall_end", { toolCall: { ...toolCall, arguments: { command: "pwd" } } });
  h.update("toolcall_end", { toolCall: { ...toolCall, arguments: { command: "pwd" } } });
  h.advance(500);
  h.end(0, "toolUse");
  assert.equal(h.status(), "✓ ~12.0 t/s · AVG ~12.0 t/s · TTFT 500ms");
});

test("repeated start and end events do not double count", (t) => {
  const h = harness(t);
  const toolCall = { type: "toolCall", id: "call-1", name: "bash", arguments: { command: "pwd" } };
  h.begin();
  h.update("toolcall_start", {}, [toolCall]);
  h.update("toolcall_start", {}, [toolCall]);
  h.advance(1_000);
  h.update("toolcall_end", { toolCall });
  h.update("toolcall_end", { toolCall });
  h.end(0, "toolUse");
  assert.equal(h.status(), "✓ ~6.00 t/s · AVG ~6.00 t/s · TTFT 0ms");
});

test("block completions fill missing bytes once and never create live samples", (t) => {
  const h = harness(t);
  h.begin();
  h.delta("ab");
  h.advance(1_000, false);
  h.delta("cd");
  assert.equal(h.status(), "◌ measuring 1.0s");
  h.update("text_end", { content: "abcdefgh" });
  h.update("thinking_end", { content: "🙂", contentIndex: 1 });
  h.update("toolcall_end", {
    contentIndex: 2,
    toolCall: { type: "toolCall", id: "call-1", name: "a", arguments: {} },
  });
  h.advance(1_000);
  assert.equal(h.status(), "◌ measuring 2.0s");
  h.end(0);
  // 8 text + 4 thinking + 3 tool bytes => 4 tokens over one second of output.
  assert.equal(h.status(), "✓ ~4.00 t/s · AVG ~4.00 t/s · TTFT 0ms");
});

test("UTF-8 fallback rounds once and keeps the estimated marker", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(2_000);
  h.delta("你好🙂", "thinking_delta");
  h.update("thinking_end", { content: "你好🙂" });
  h.end(0);
  assert.equal(h.status(), "✓ ~1.50 t/s · AVG ~1.50 t/s · TTFT 2.0s");
});

test("errors, cancellations, deferred and empty responses keep the last success", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("baseline");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(50);
  for (const reason of ["error", "aborted", "deferred", "pending"]) {
    h.begin();
    h.advance(5_000);
    h.delta("partial output");
    h.advance(1_000);
    h.end(0, reason);
    assert.equal(h.status(), "✓ 100 t/s · AVG 100 t/s · TTFT 1.0s");
    assert.equal(h.timers.size, 0);
  }
  h.begin();
  h.advance(2_000);
  h.end(100);
  assert.equal(h.status(), "✓ 100 t/s · AVG 100 t/s · TTFT 1.0s");
});

test("retries reset request timing, output and samples", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("bad".repeat(100));
  h.end(500, "error");

  h.advance(20_000);
  h.begin();
  h.advance(500);
  h.emit("before_provider_request", { payload: {} });
  h.advance(1_000);
  h.delta("hello");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(20);
  assert.equal(h.status(), "✓ 40.0 t/s · AVG 40.0 t/s · TTFT 1.0s");
});

test("background provider calls outside a turn are ignored", (t) => {
  const h = harness(t);
  h.advance(1_000);
  h.emit("before_provider_request", { payload: {} });
  h.delta("compaction output");
  h.end(500);
  assert.equal(h.status(), undefined);
  assert.equal(h.timers.size, 0);
});

test("turn and agent end stop tracking and ignore late output", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("hello");
  h.emit("turn_end");
  assert.equal(h.timers.size, 0);
  const status = h.status();
  h.delta("late output");
  h.end(999);
  assert.equal(h.status(), status);
  h.emit("agent_end");
  assert.equal(h.timers.size, 0);
});

test("session start and tree navigation clear statistics and the status", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("hello");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(20);
  assert.equal(h.status(), "✓ 40.0 t/s · AVG 40.0 t/s · TTFT 1.0s");

  h.emit("session_tree");
  assert.equal(h.status(), undefined);
  assert.equal(h.timers.size, 0);

  h.begin();
  assert.equal(h.status(), "◌ waiting 0ms");
  h.end(0, "error");
  assert.equal(h.status(), undefined);
});

test("shutdown stops the timer and clears the status", (t) => {
  const h = harness(t);
  h.begin();
  h.advance(100);
  h.emit("session_shutdown");
  assert.equal(h.timers.size, 0);
  assert.equal(h.status(), undefined);
});

test("print mode creates no timers and no status updates", (t) => {
  const h = harness(t, false);
  h.begin();
  h.advance(1_000);
  h.delta("hello");
  h.advance(1_000);
  h.end(20);
  assert.equal(h.statuses.length, 0);
  assert.equal(h.timers.size, 0);
});

test("the details command renders a report and closes on escape", async (t) => {
  const h = harness(t);
  h.begin();
  h.advance(1_000);
  h.delta("hello");
  h.advance(500);
  h.delta("more");
  h.advance(500);
  h.end(20, "toolUse");

  const command = h.commands.get("token-speed");
  assert.ok(command);
  let rendered;
  let closed = false;
  const custom = async (factory) => {
    const component = factory(
      {},
      { fg: (_color, text) => text },
      { matches: (data, keybinding) => data === "\x1b" && keybinding === "tui.select.cancel" },
      () => {
        closed = true;
      },
    );
    rendered = component.render(80);
    component.handleInput("\x1b");
  };
  const commandCtx = {
    mode: "tui",
    hasUI: true,
    ui: {
      theme: { fg: (_color, text) => text },
      custom,
      notify() {
        assert.fail("interactive mode must not notify");
      },
    },
  };
  await command.handler("", commandCtx);

  assert.ok(closed);
  assert.ok(rendered.every((line) => line.length <= 56), "the report must fit the requested width");
  const text = rendered.join("\n");
  assert.match(text, /Token Speed/);
  assert.match(text, /Last response/);
  assert.match(text, /Generation speed\s+40\.0 t\/s/);
  assert.match(text, /Request throughput\s+10\.0 t\/s/);
  assert.match(text, /First token\s+1\.0s/);
  assert.match(text, /Session/);
  assert.match(text, /esc close/);
});

test("the details command is informational outside the interactive UI", async (t) => {
  const h = harness(t);
  const notifications = [];
  const command = h.commands.get("token-speed");
  assert.ok(command);
  await command.handler("", {
    mode: "print",
    hasUI: false,
    ui: {
      theme: { fg: (_color, text) => text },
      notify: (message, type) => notifications.push([message, type]),
      custom: async () => assert.fail("print mode must not open a panel"),
    },
  });
  assert.deepEqual(notifications, [
    ["Token speed details are available in the interactive UI.", "info"],
  ]);
});
