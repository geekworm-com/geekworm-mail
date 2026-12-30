# Mac mini M4 开发交接

P1 已完成（`98d696e`）。P2 已实现 macOS 核心，开发版本 0.11.0，尚未发布。下一阶段为 **P3 安装与接入**。

先读 [AGENTS.md](AGENTS.md)、[技术设计](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)第 2.3、7 节和[验收记录](docs/ACCEPTANCE.md)。

- 在 Mac 上执行 `npm ci`、`npm test`。本机测试需要 OpenSSL 和回环端口，使用隔离的 HOME、合成邮件及模拟服务器。单独构建用 `npm run build:macos`，产物在 `build/macos/geekworm-mail.cjs`。Windows 仍用原构建目录及 .NET 编译器。
- 已有 CLI、MCP STDIO、`--init`、`--credential`、`--check` 和共用的 `--mcp-config` 输出。凭据采用可逆 Base64，安装说明必须提醒用户保护数据目录。预览使用独立密钥，升级时保留用户数据和提交记录。
- P3 处理安装、升级、回退、卸载、状态与 Codex 注册，复核安装后的绝对路径并验证 M01 安装部分、M03 和 M06。当前没有 Mac 发布包，未改用户 PATH、客户端配置或真实邮箱。Windows A01～A26 仍需在 Windows 上回归。
