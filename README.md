# dsh-connect-maibot

> DSH 端插件：把 DeepSeek Harness（DSH）和 MaiBot 连起来

配套 MaiBot 端插件：[sunhaochen28/maibot-connect-dsh](https://github.com/sunhaochen28/maibot-connect-dsh)

本插件让 DSH 通过本机 HTTP 读取 MaiBot 的人格、学习内容与长期记忆，与 MaiBot 对话，并通过 MaiBot 或 OneBot 向指定 QQ 用户/群发送消息。默认只监听本机回环地址「127.0.0.1」，不对外网暴露。

## 功能

- **MaiBot 设置页**：连接测试、配置修改、记忆同步、手动压缩、启用开关
- **记忆同步与注入**：从 MaiBot 拉取人格、黑话、表达方式、长期记忆，保存到 DSH profile 目录，并生成 systemPrompt capsule；仅注入到选中的目标会话
- **对话窗口**：标题栏按钮打开对话窗口，直接调用 MaiBot 内部聊天接口
- **长对话自动压缩**：会话达到 30 条时保留最近 12 条，单条摘要不超过 220 字，累计摘要不超过 3600 字；不调用 LLM
- **发送消息工具**：
  - `qq_send_message`：通过本机 SnowLuma 的 OneBot v11 HTTP 接口直接发送（不经过 MaiBot）
  - `maibot_send_message`：经 MaiBot 的 `/maibot-bridge/send`，走 MaiBot 会话与出站链路
- **HTTP API**：供设置页、脚本或其他工具调用

## 目录结构

- `index.js`：host 端插件入口（HTTP 路由、配置、同步、记忆、systemPrompt 注入、会话压缩、发送消息工具）
- `client.js`：client 端界面（设置页、标题栏按钮、对话窗口、压缩按钮）
- `cordis.patch.yml`：DSH 插件 bundle patch
- `package.json`：插件元数据
- `LICENSE`：MIT

## 环境要求

- Node.js ≥ 20
- DSH（带 Web UI 和插件管理）
- MaiBot 已安装并启用 MaiBot 端插件 [maibot-connect-dsh](https://github.com/sunhaochen28/maibot-connect-dsh)，默认 HTTP `http://127.0.0.1:8799`
- 使用 `qq_send_message` 时需要本机 SnowLuma（或任意 OneBot v11 实现）提供 HTTP 接口，默认 `http://127.0.0.1:3000`

## 安装

1. 把本目录放到 DSH profile 的插件目录（或建软链接）：

```bash
mkdir -p ~/.dsh/profiles/web/node_modules/@local
ln -s /path/to/dsh-connect-maibot ~/.dsh/profiles/web/node_modules/@local/maibot-bridge
```

2. 在 DSH 插件管理中启用 `@local/maibot-bridge`（`cordis.patch.yml` 会插入 `id: maibot-bridge` 的插件条目），然后重启 DSH Web。

3. 打开 DSH Web 设置页的 MaiBot 设置，确认 MaiBot 端口（默认 `8799`）与可选 token，点击「测试」确认连通。

> 插件启用名称与界面以当前 DSH 版本为准；本插件不含第三方依赖，无需安装 npm 包。

## 配置

配置保存在 `~/.dsh/profiles/web/maibot-bridge/state.json`（可用 `DSH_PROFILE_DIR` 或 `DSH_HOME` 覆盖 profile 目录）。默认值：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `port` | `8799` | MaiBot 插件 HTTP 端口（主机固定为 127.0.0.1） |
| `token` | `""` | 与 MaiBot `[bridge] token` 一致；非空时请求头携带 `X-Maibot-Bridge-Token` |
| `onebotUrl` | `http://127.0.0.1:3000` | OneBot v11 HTTP 地址（`qq_send_message` 使用） |
| `onebotToken` | `""` | OneBot HTTP access token，非空时以 `Authorization: Bearer` 发送 |
| `enabled` | `false` | 是否启用同步、注入与对话 |
| `targetSessionId` | `""` | 注入人格/记忆的目标 DSH 会话 ID |
| `nickname` | `""` | 展示昵称，默认取 MaiBot 昵称 |

运行期间还会在同一目录生成 `memory.json`、`memory.md` 等数据文件，**不要提交到仓库**。

## HTTP API

挂载在 DSH Web 的 `http://127.0.0.1:3080/maibot-bridge/api`：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/ping` | 插件存活检查 |
| GET / POST | `/config` | 读取 / 更新配置；POST 可带 `sync: true` 立即同步 |
| POST | `/test` | 测试与 MaiBot 的连通性 |
| POST | `/sync` | 同步 MaiBot 人格 / 学习内容 / 长期记忆 |
| GET | `/memory` | 读取当前 capsule 与 memory |
| GET | `/history` | 读取指定会话历史（`sessionId`） |
| POST | `/compress` | 手动压缩会话（需 `sessionId`） |
| POST | `/chat` | 向 MaiBot 发消息：`{ "text": "...", "sessionId": "..." }` |
| POST | `/qq/send` | 直接发 QQ：`{ "user_id" \| "group_id": "...", "message": "..." }` |
| POST | `/maibot/send` | 经 MaiBot 发 QQ：`{ "user_id" \| "group_id": "...", "message": "..." }` |

- `user_id` 与 `group_id` 只能填一个，必须为目标数字。
- `qq/send` 消息上限 4000 字，`maibot/send` 上限 2000 字。
- 返回示例（`/qq/send`）：`{ "ok": true, "kind": "private", "target": "123456", "message_id": "..." }`
- 返回示例（`/maibot/send`）：`{ "ok": true, "kind": "group", "target": "123456", "stream_id": "...", "message_id": "..." }`

## DSH 工具

| 工具 | 参数 | 说明 |
| --- | --- | --- |
| `qq_send_message` | `{ user_id?, group_id?, message }` | 通过 OneBot 直接发 QQ，返回 `ok` / `kind` / `target` / `message_id` |
| `maibot_send_message` | `{ user_id?, group_id?, message }` | 通过 MaiBot 发送，返回 `ok` / `kind` / `target` / `stream_id` / `message_id` |

## 安全

- 所有出站请求固定连接本机 `127.0.0.1`；请勿把端口映射到公网。
- 两端可配置相同的 token 进行校验；token 只在请求头传输。
- 请不要提交 `state.json`、`memory.json`、`memory.md`、日志或真实 token。
- 本仓库不包含任何 QQ 号、个人路径或真实凭据。

## 许可证

MIT，见 [LICENSE](./LICENSE)。
