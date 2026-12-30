# Mac mini M4 开发交接

P2 已推送（`8796f6b`）。P3 已完成 macOS 安装和 Codex 接入开发，版本 0.11.0，尚未正式发布。下一阶段为 **P4 M4 实测**。

先读 [AGENTS.md](AGENTS.md)、[技术设计](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)第 2.3、7 节和[验收记录](docs/ACCEPTANCE.md)。

- 在 Mac 上执行 `npm ci` 和 `npm test`。测试使用隔离 HOME、CODEX_HOME、OpenSSL 和本机回环端口。单独构建使用 `npm run build:macos`，开发包位于 `build/macos/Geekworm-Mail-0.11.0-macos.zip`。Windows 保持独立构建。
- 按 [Mac 安装说明](packaging/macos/INSTALL.md) 验证下载后的首次打开、权限提示、安装与回退。安装默认不注册 Codex，不修改 shell 配置。注册和卸载应使用同一个 CODEX_HOME。凭据采用可逆 Base64，预览使用独立密钥。
- P3 已在隔离环境核对 Codex CLI 读取注册、SDK 发现九项工具和 CLI/MCP 共用状态。P4 仍需从 Finder 启动 Codex 实测，核对并发、中文及无权访问的附件路径，按 M01～M06 记录结果。尚未更改真实客户端配置或使用真实邮箱。
- P5 在 Windows 回归 A01～A26，核实双平台正式发布包、下载链接与双语说明。
