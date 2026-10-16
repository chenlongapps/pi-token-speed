<h1 align="center">pi-token-speed</h1>

<p align="center">在 <a href="https://pi.dev/">Pi Coding Agent</a> 状态栏查看实时 token 生成指标。</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@chenlongapps/pi-token-speed" target="_blank" rel="noopener noreferrer"><img alt="npm" src="https://img.shields.io/npm/v/%40chenlongapps%2Fpi-token-speed?style=flat-square&logo=npm" /></a>
  <a href="https://www.npmjs.com/package/@chenlongapps/pi-token-speed" target="_blank" rel="noopener noreferrer"><img alt="npm downloads" src="https://img.shields.io/npm/dm/%40chenlongapps%2Fpi-token-speed?style=flat-square" /></a>
  <a href="https://pi.dev/" target="_blank" rel="noopener noreferrer"><img alt="Pi extension" src="https://img.shields.io/badge/Pi-extension-5A67D8?style=flat-square" /></a>
  <a href="LICENSE" target="_blank" rel="noopener noreferrer"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-yellow?style=flat-square" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <strong>简体中文</strong>
</p>

```text
TPS: ~42.0 · AVG: 38.5 · TTFT: 1.2
```

---

### 安装

```bash
pi install npm:@chenlongapps/pi-token-speed@latest
```

> [!NOTE]
> 需要 Node.js **22.19.0 或更高版本**及 [Pi Coding Agent](https://pi.dev/)。

模型响应期间，指标显示在 Pi 的终端状态栏，无需配置。

### 指标

| 指标 | 定义 |
| --- | --- |
| `TPS`（流式） | 最近可观测的文本、thinking 和工具参数输出速度，流式期间为估算值，以 `~` 标记 |
| `TPS`（完成后） | 最近一次成功响应的 `usage.output` ÷ 该请求全程耗时 |
| `AVG` | 成功响应的输出 token 总数 ÷ 请求耗时总和，即按时长加权的会话平均值 |
| `TTFT` | 这些成功响应从请求开始到首个可观测输出（文本、思考或工具调用）的平均延迟 |

TPS 和 AVG 的单位为 token/秒，TTFT 的单位为秒。

#### 行为说明

- 实时 TPS 使用 **2 秒滑动窗口**，将文本、thinking 和工具参数 delta 按 **UTF-8 字节数 ÷ 4** 估算为 token，再用窗口内首末样本之间的 token 增量除以时间差。至少需要两个不同时间戳的样本，且跨度达到 **500 ms**；首个样本仅作为基线。使用指数加权移动平均（EWMA，**α = 0.35**）平滑。
- **100 ms** 刷新定时器只在收到新 delta 时重新计算实时 TPS。停顿期间保留最后有效读数，每次请求重置窗口和 EWMA。
- 工具名称及块结束时补全的缺失内容参与 TTFT 判定和字节兜底，并保持去重，但不作为新的流式 delta 样本。
- 请求耗时从 `before_provider_request` 计至 `message_end`。自定义 provider 未触发请求钩子时，回退到 `turn_start`。所有 provider 使用同一口径。完成后的 TPS 和 AVG 包含首个输出前的等待；AVG 不包含请求之间的工具执行和用户等待。
- Pi 的 `usage.output` 已包含 reasoning token，不会再累加 `usage.reasoning`，也不会计入输入或缓存 token。
- 最终 `usage.output` 缺失、无效或为零时，使用 `ceil(累计 UTF-8 字节数 / 4)` 兜底，仅对整个响应取整一次。该响应的 TPS 保留 `~`；AVG 中只要包含字节估算响应，也会一直保留 `~`，直到会话统计重置。
- 只有带可观测输出、请求耗时为正，且以 `stop`、`length` 或 `toolUse` 完成的响应计入 AVG 和 TTFT。错误、取消、延期和空输出不计入。
- 统计仅保存在内存中，会话开始、重载、替换或树导航时重置。Print/JSON 模式不输出状态，也不创建定时器。
- 实时 TPS 估算可观测输出的速度；完成后的 TPS 衡量客户端测得的请求全程吞吐量，包含网络等待和隐藏推理阶段，不代表服务端纯生成速度。不推测隐藏 token，也不使用模型专属倍率。

例如，请求耗时 12 秒、首个输出出现在第 10 秒、`usage.output` 为 1200，作为会话中的唯一样本时，最终显示 `TPS: 100 · AVG: 100 · TTFT: 10.0`。

### 开发

```bash
npm ci
npm run check
npm test
npm run pack:check
```

开发依赖固定为 Pi `0.85.1`、TypeScript `5.9.3` 和 Node.js 类型 `22.19.19`。扩展通过单个 `index.ts` 入口使用 Pi 官方扩展 API，无额外运行时依赖，无需构建。

测试直接导入 TypeScript 入口，使用可控时钟和定时器 mock，不调用模型 API。手动冒烟检查可通过以下命令启动交互式离线 Pi，并显式加载 `./index.ts`：

```bash
npm run smoke
```

### 致谢

参考了 [OpenCode Token Usage](https://github.com/chenlongapps/opencode-token-usage) 的吞吐量计算方式。

### 许可证

[MIT](LICENSE)
