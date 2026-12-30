<h1 align="center">pi-token-speed</h1>

<p align="center">Real-time token throughput and latency for <a href="https://pi.dev/">Pi Coding Agent</a>.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@chenlongapps/pi-token-speed" target="_blank" rel="noopener noreferrer"><img alt="npm" src="https://img.shields.io/npm/v/%40chenlongapps%2Fpi-token-speed?style=flat-square&logo=npm" /></a>
  <a href="https://www.npmjs.com/package/@chenlongapps/pi-token-speed" target="_blank" rel="noopener noreferrer"><img alt="npm downloads" src="https://img.shields.io/npm/dm/%40chenlongapps%2Fpi-token-speed?style=flat-square" /></a>
  <a href="https://pi.dev/" target="_blank" rel="noopener noreferrer"><img alt="Pi extension" src="https://img.shields.io/badge/Pi-extension-5A67D8?style=flat-square" /></a>
  <a href="LICENSE" target="_blank" rel="noopener noreferrer"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-yellow?style=flat-square" /></a>
</p>

<p align="center">
  <strong>English</strong> |
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img
    src="https://raw.githubusercontent.com/chenlongapps/pi-token-speed/main/docs/status-line.svg"
    width="1000"
    alt="Pi explains why 144 tokens take 4.8 seconds at 40 t/s. The footer shows live estimates, then ✓ 40.0 t/s · AVG 40.0 t/s · TTFT 1.2s."
  />
</p>

---

### Installation

```bash
pi install npm:@chenlongapps/pi-token-speed@latest
```

> [!NOTE]
> Requires Node.js **22.19.0 or later** and [Pi Coding Agent](https://pi.dev/).

Metrics appear in Pi's terminal status bar while a model responds. No configuration is required.

### Status line

| State | Example | Meaning |
| --- | --- | --- |
| Waiting | `◌ waiting 1.0s` | Request sent, no text, thinking or tool call has arrived |
| Measuring | `◌ measuring 500ms` | Output is arriving, not enough evidence for a rate yet |
| Streaming | `● ~42.8 t/s` | Recent observable output speed |
| Idle | `◌ ~42.8 t/s · 2.0s idle` | A response is open but no new output arrived for 1.5 s; the last rate keeps its slot |
| Done | `✓ 41.6 t/s` | Latest successful response's generation speed, or its request throughput when generation was not observable |
| Average | `AVG 38.5 t/s` | Duration-weighted session average over generation spans |
| First token | `TTFT 1.2s` | Session average delay to the first observable output |

Only the leading group changes between states; once the session has a counted response, `AVG` and `TTFT` stay in the same trailing slots in every state, so the line never reshuffles or changes width.

`~` marks an estimate, or a request-throughput fallback when generation speed could not be observed. The state glyph uses the active Pi theme color; values use the theme's muted color and labels use dim, with no bold, so the footer stays out of the way while the conversation keeps the visual focus.

### Details

Run `/token-speed` to open a panel with the latest response and the session summary. It shows both generation speed and request throughput, plus first-token delay, output tokens, duration and response count. Press `Escape`, `q` or `Enter` to close it. The command never sends a prompt to the model.

### Metrics

| Metric | Definition |
| --- | --- |
| `TPS` (streaming) | Recent observable text, thinking and tool-argument output speed, estimated while streaming |
| `TPS` (completed) | Generation speed over the latest response's first-to-last observable output |
| `AVG` | Output tokens from successful responses divided by their generation spans; a duration-weighted session average |
| `TTFT` | Average delay from request start to the first observable output across those responses |

TPS and AVG are measured in tokens per second; TTFT is measured in milliseconds or seconds. The details panel also reports **request throughput**, which divides the same output tokens by the full request duration.

### Behavior

- Live TPS uses a **2-second** window for steady streams and a **30-second** window for sparse or slow delivery. A fast reading requires at least **3 samples**, a **500 ms** span and **8 estimated tokens**; the slow fallback requires a **3-second** span and inter-arrival gaps of at least **500 ms**.
- A single chunk carrying more than **75%** of a window's output is treated as buffered delivery, not throughput, and does not publish a spike. Rates are smoothed with a time-based EWMA (**α = 0.35** per 500 ms), so the smoothing weight depends on elapsed time rather than chunk count.
- Deltas are grouped into fixed **50 ms** buckets. This keeps a continuous sub-50 ms stream advancing through the window instead of collapsing into a single sample.
- A **100 ms** timer refreshes the status only when the text changes. Elapsed progress is shown in 500 ms steps to keep the footer quiet. After **1.5 s** without output the line switches to idle and the old rate is not resumed; fresh output must earn a new reading. Each request attempt starts a fresh window.
- Only the leading group changes between states; the live rate keeps that slot even while idle. `AVG` and `TTFT` are pinned to the trailing slots in every state once the session has a counted response, so the footer does not jump when waiting turns into streaming. The very first request of a session has no history yet, so its tail appears at completion.
- Live deltas are converted at **one token per 4 UTF-8 bytes**; the whole-response fallback is `ceil(total UTF-8 bytes / 4)`, rounded once, and keeps `~`.
- Tool names and content filled in at block completion count toward TTFT and the fallback, with duplicates removed, but do not create live samples.
- Request duration runs from `before_provider_request` to `message_end` and drives TTFT and request throughput. If a custom provider omits the request hook, timing starts at `turn_start`.
- Completed TPS uses the first-to-last observable output span, so a short reply is not diluted by a long wait before its first token. It falls back to the full request duration when visible thinking covers less than half of `usage.reasoning` (hidden or summarized reasoning) or when the output span is shorter than **250 ms**. That fallback keeps `~`.
- Pi's `usage.output` already includes reasoning tokens, so `usage.reasoning` is never added again. Input and cached tokens are excluded.
- When final `usage.output` is missing, invalid or zero, the byte fallback marks that response as estimated; AVG keeps `~` while it includes any estimated response.
- Only responses with observable output, positive duration and a `stop`, `length` or `toolUse` completion enter AVG and TTFT. Errors, cancellations, deferred responses and empty output are excluded, and the previous reading stays visible.
- Statistics stay in memory and reset on session start, reload, replacement or tree navigation. Print/JSON mode creates no timers and no status updates.
- Generation speed measures client-observed output while the stream is active. Request throughput includes the wait before the first output and any hidden reasoning, so it is lower for short replies. Hidden token counts are not inferred, and no model-specific multipliers are used.

For example, a 12-second request whose first output arrives at 10 seconds, whose last output arrives at 12 seconds and whose `usage.output` is 1200 ends at `✓ 600 t/s · AVG 600 t/s · TTFT 10.0s`; the details panel reports request throughput `100 t/s` for the same response.

### Development

```bash
npm ci
npm run check
npm test
npm run pack:check
```

Development dependencies are pinned to Pi `0.85.1`, TypeScript `5.9.3`, and Node.js types `22.19.19`. The extension is a single npm package with `index.ts` as its only entry point; pure calculations live under `src/core`, terminal presentation under `src/ui`, and there are no runtime dependencies or build steps.

Tests import the TypeScript sources directly and use mocked clocks and timers without calling model APIs. To launch an interactive, offline Pi instance with `./index.ts` explicitly loaded:

```bash
npm run smoke
```

### Acknowledgments

Inspired by the throughput calculations in [OpenCode Token Usage](https://github.com/chenlongapps/opencode-token-usage).

### License

[MIT](LICENSE)
