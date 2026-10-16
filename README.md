<h1 align="center">pi-token-speed</h1>

<p align="center">Real-time token generation metrics for <a href="https://pi.dev/">Pi Coding Agent</a>.</p>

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

```text
TPS: ~42.0 · AVG: 38.5 · TTFT: 1.2
```

---

### Installation

```bash
pi install npm:@chenlongapps/pi-token-speed@latest
```

> [!NOTE]
> Requires Node.js **22.19.0 or later** and [Pi Coding Agent](https://pi.dev/).

Metrics appear in Pi's terminal status bar during model responses. No configuration is required.

### Metrics

| Metric | Definition |
| --- | --- |
| `TPS` (streaming) | Recent observable text, thinking and tool-argument output speed, estimated while streaming and marked with `~` |
| `TPS` (completed) | The latest successful response's `usage.output` divided by its full request duration |
| `AVG` | Total output tokens from successful responses divided by their total request duration; a duration-weighted session average |
| `TTFT` | Average delay from request start to the first observable output (text, thinking or a tool call) across those successful responses |

TPS and AVG are measured in tokens per second; TTFT is measured in seconds.

#### Behavior

- Live TPS uses a **2-second sliding window**, estimating tokens from text, thinking and tool-argument deltas at **one token per 4 UTF-8 bytes**. It divides the increase in estimated tokens between the window's first and last samples by their elapsed time. At least two distinct sample timestamps spanning **500 ms** are required; the first sample is only a baseline. Rates are smoothed with an exponentially weighted moving average (EWMA, **α = 0.35**).
- A **100 ms** refresh timer recalculates live TPS only when new deltas arrive. Pauses retain the last valid reading. Each request starts a fresh window and EWMA.
- Tool names and missing content supplied at block completion count toward TTFT and the byte fallback, with duplicates removed, but do not create live delta samples.
- Request duration runs from `before_provider_request` to `message_end`. If a custom provider omits the request hook, timing starts at `turn_start`. All providers use the same calculation. Completed TPS and AVG include the wait before the first output; AVG excludes tool execution and user waiting between requests.
- Pi's `usage.output` already includes reasoning tokens, so `usage.reasoning` is never added again. Input and cached tokens are excluded.
- When final `usage.output` is missing, invalid or zero, the fallback is `ceil(total UTF-8 bytes / 4)`, rounded once for the whole response. That response's TPS keeps `~`; AVG also keeps `~` if any included response used the fallback, until session statistics reset.
- Only responses with observable output, positive request duration and a `stop`, `length` or `toolUse` completion enter AVG and TTFT. Errors, cancellations, deferred responses and empty output are excluded.
- Statistics stay in memory and reset on session start, reload, replacement or tree navigation. Print/JSON mode produces no status updates or timers.
- Live TPS estimates observable output speed. Completed TPS measures throughput over the client's full request duration, including network waiting and hidden reasoning, not pure server generation speed. Hidden token counts are not inferred, and no model-specific multipliers are used.

For example, a 12-second request whose first output arrives at 10 seconds and whose `usage.output` is 1200 ends at `TPS: 100 · AVG: 100 · TTFT: 10.0` when it is the session's only sample.

### Development

```bash
npm ci
npm run check
npm test
npm run pack:check
```

Development dependencies are pinned to Pi `0.85.1`, TypeScript `5.9.3`, and Node.js types `22.19.19`. The extension uses Pi's official extension API through a single `index.ts` entry point, with no additional runtime dependencies and no build step.

Tests import the TypeScript entry point directly and use mocked clocks and timers without calling model APIs. To launch an interactive, offline Pi instance with `./index.ts` explicitly loaded for a manual smoke check:

```bash
npm run smoke
```

### Acknowledgments

Inspired by the throughput calculations in [OpenCode Token Usage](https://github.com/chenlongapps/opencode-token-usage).

### License

[MIT](LICENSE)
