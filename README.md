<<<<<<< HEAD
# DSH 端：@local/maibot-bridge

这是 MaiBot ↔ DSH 双端桥接的 DSH 插件部分。

- host：`index.js`（HTTP 路由、MaiBot profile 同步、DSH 记忆写入、systemPrompt 注入、`qq_send_message` 工具与 `/maibot-bridge/api/qq/send` OneBot 直发路由，以及 `maibot_send_message` 工具与 `/maibot-bridge/api/maibot/send` 经 MaiBot 发送路由）
- client：`client.js`（设置页、标题栏对话按钮、对话窗口、压缩按钮）
- patch：`cordis.patch.yml`

完整安装、端口、功能、压缩机制与恢复说明见上级目录的 [README.md](../README.md)。
=======
# dsh-connect-maibot
Achieve interconnection between dsh and maibot
>>>>>>> 469ee8c0fd4b5eedcdec0e49d8dd9508b6736fc5
