<h1 align="center">pi-token-speed</h1>

<p align="center">在 <a href="https://pi.dev/">Pi Coding Agent</a> 状态栏查看实时 token 吞吐量与延迟。</p>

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

<p align="center">
  <img
    src="https://raw.githubusercontent.com/chenlongapps/pi-token-speed/main/docs/status-line.svg"
    width="1000"
    alt="Pi 用 144 个输出 token 解释生成速度 40 t/s 与请求吞吐量 30 t/s 的差异。页脚先显示实时估算，完成后显示 ✓ 40.0 t/s · AVG 40.0 t/s · TTFT 1.2s。"
  />
</p>

---

### 安装

```bash
pi install npm:@chenlongapps/pi-token-speed@latest
```

> [!NOTE]
> 需要 Node.js **22.19.0 或更高版本**及 [Pi Coding Agent](https://pi.dev/)。

模型响应期间，指标显示在 Pi 的终端状态栏，无需配置。

### 状态栏

| 状态 | 示例 | 含义 |
| --- | --- | --- |
| 等待 | `◌ waiting 1.0s` | 请求已发出，尚未收到文本、thinking 或工具调用 |
| 测量中 | `◌ measuring 500ms` | 已有输出，但样本还不足以给出速率 |
| 流式 | `● ~42.8 t/s` | 最近可观测的输出速度 |
| 停顿 | `◌ ~42.8 t/s · 2.0s idle` | 响应仍在进行，但 1.5 秒内没有新输出；上一次速率保持原位 |
| 完成 | `✓ 41.6 t/s` | 最近一次成功响应的生成速度；无法观测生成阶段时回退为请求吞吐量 |
| 平均 | `AVG 38.5 t/s` | 按生成阶段时长加权的会话平均值 |
| 首 token | `TTFT 1.2s` | 会话平均首个可观测输出延迟 |

跨状态时只有首组内容变化：会话有了成功响应之后，`AVG` 与 `TTFT` 在每种状态下都固定占行尾相同的两组，状态栏不会重排或改变宽度。

`~` 表示估算值，或表示生成阶段无法观测时回退到请求吞吐量。状态图标使用当前 Pi 主题色；数值使用主题的弱化色（muted），标签使用更淡的 dim，全都不加粗，让状态栏退到背景、把视觉焦点留给对话正文。

### 详情面板

输入 `/token-speed` 打开面板，查看最近一次响应与会话汇总。面板同时显示生成速度和请求吞吐量，以及首 token 延迟、输出 token、耗时和响应次数。按 `Escape`、`q` 或 `Enter` 关闭。该命令不会向模型发送提示词。

### 指标

| 指标 | 定义 |
| --- | --- |
| `TPS`（流式） | 最近可观测的文本、thinking 和工具参数输出速度，流式期间为估算值 |
| `TPS`（完成后） | 最近一次响应从首个到最后一个可观测输出的生成速度 |
| `AVG` | 成功响应的输出 token 总数 ÷ 生成阶段耗时总和，即按时长加权的会话平均值 |
| `TTFT` | 这些成功响应从请求开始到首个可观测输出（文本、思考或工具调用）的平均延迟 |

TPS 和 AVG 的单位为 token/秒，TTFT 以毫秒或秒显示。详情面板还会显示 **请求吞吐量**，即同样的输出 token 除以完整请求耗时。

#### 行为说明

- 实时 TPS 对稳定输出使用 **2 秒**窗口，对稀疏或慢速输出使用 **30 秒**窗口。快速读数至少需要 **3 个样本**、**500 ms** 跨度和 **8 个估算 token**；慢速回退需要 **3 秒**跨度和至少 **500 ms** 的到达间隔。
- 单个数据块若占窗口输出的 **75%** 以上，会被视为缓冲投递而非真实吞吐，不会发布尖峰读数。速率使用基于时间的 EWMA（每 500 ms **α = 0.35**）平滑，平滑权重取决于经过时间而非分块数量。
- delta 按固定 **50 ms** 分桶。这样连续的亚 50 ms 输出也会持续推进采样窗口，而不会全部合并成一个样本。
- **100 ms** 定时器只在文本变化时刷新状态；等待进度以 500 ms 为步长显示，避免状态栏频繁跳动。超过 **1.5 秒**没有输出会切换为停顿状态，旧速率不会直接恢复，新输出需要重新形成读数。每次请求尝试都会重置窗口。
- 跨状态时只有首组内容变化，实时速率即使在停顿状态下也保持首组位置；会话有了成功响应后，`AVG` 与 `TTFT` 在等待、测量、流式、停顿和完成各状态下固定占据行尾同样的两组，因此从等待进入流式时状态栏不会重排。会话的第一次请求没有历史数据，尾部两组会在完成时才出现。
- 实时估算按 **UTF-8 字节数 ÷ 4** 折算；整段响应兜底使用 `ceil(累计 UTF-8 字节数 / 4)`，只取整一次，并保留 `~`。
- 工具名称及块结束时补全的内容参与 TTFT 判定和字节兜底，并保持去重，但不作为新的流式 delta 样本。
- 请求耗时从 `before_provider_request` 计至 `message_end`，用于 TTFT 和请求吞吐量。自定义 provider 未触发请求钩子时，回退到 `turn_start`。
- 完成后的 TPS 使用首个到最后一个可观测输出的生成阶段，因此短回复不会被很长的首 token 等待稀释。若可见 thinking 不足 `usage.reasoning` 的一半（隐藏或摘要推理），或可观测输出跨度短于 **250 ms**，则回退到完整请求耗时，并保留 `~`。
- Pi 的 `usage.output` 已包含 reasoning token，因此不会再累加 `usage.reasoning`，也不计入输入或缓存 token。
- 最终 `usage.output` 缺失、无效或为零时使用字节兜底，该响应标记为估算；只要 AVG 中仍包含估算响应，就会一直保留 `~`。
- 只有带可观测输出、请求耗时为正，且以 `stop`、`length` 或 `toolUse` 完成的响应计入 AVG 和 TTFT。错误、取消、延期和空输出不计入，并保留上一次读数。
- 统计仅保存在内存中，会话开始、重载、替换或树导航时重置。Print/JSON 模式不输出状态，也不创建定时器。
- 生成速度衡量流式期间客户端可观测的输出速度；请求吞吐量包含首个输出前的等待和隐藏推理，因此短回复会明显更低。不推测隐藏 token，也不使用模型专属倍率。

例如，请求耗时 12 秒、首个输出出现在第 10 秒、最后一个输出出现在第 12 秒、`usage.output` 为 1200，最终显示 `✓ 600 t/s · AVG 600 t/s · TTFT 10.0s`；同一响应在详情面板中的请求吞吐量为 `100 t/s`。

### 开发

```bash
npm ci
npm run check
npm test
npm run pack:check
```

开发依赖固定为 Pi `0.85.1`、TypeScript `5.9.3` 和 Node.js 类型 `22.19.19`。这是单个 npm 包形式的扩展，唯一入口是 `index.ts`；纯计算位于 `src/core`，终端展示位于 `src/ui`，无运行时依赖，也不需要构建。

测试直接导入 TypeScript 源码，使用可控时钟和定时器 mock，不调用模型 API。手动冒烟检查可通过以下命令启动交互式离线 Pi，并显式加载 `./index.ts`：

```bash
npm run smoke
```

### 致谢

参考了 [OpenCode Token Usage](https://github.com/chenlongapps/opencode-token-usage) 的吞吐量计算方式。

### 许可证

[MIT](LICENSE)
