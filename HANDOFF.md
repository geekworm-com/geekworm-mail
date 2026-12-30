# Mac mini M4 开发交接

P2 已推送（`8796f6b`）。P3 已推送（`b158f73`），开发版本 0.11.0。**P4 M4 实测部分通过**，尚未正式发布。

先读 [AGENTS.md](AGENTS.md)、[技术设计](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)第 2.3、7 节和[验收记录](docs/ACCEPTANCE.md)。

- 在 Mac 上执行 `npm ci` 和 `npm test`。测试使用隔离 HOME、CODEX_HOME、OpenSSL 和本机回环端口。单独构建使用 `npm run build:macos`，开发包位于 `build/macos/Geekworm-Mail-0.11.0-macos.zip`。Windows 保持独立构建。
- 按 [Mac 安装说明](packaging/macos/INSTALL.md) 验证下载后的首次打开、权限提示、安装与回退。安装默认不注册 Codex，不修改 shell 配置。注册和卸载应使用同一个 CODEX_HOME。凭据采用可逆 Base64，预览使用独立密钥。
- 本机已按用户要求保留安装和 Codex 注册，未配置真实邮箱。运行 `geekworm-mail --status` 核对状态。安装后可单独运行 `node tests/codex-macos.mjs` 通过真实 Codex app-server 复核九项工具。该检查依赖已安装的 Codex，不加入常规 npm test。
- M01～M06 结果见验收记录。P4 尚需核对浏览器下载后的首次打开及权限提示、Finder 冷启动后的桌面工具列表。当前客户端为 ChatGPT.app，自动化无法操作它。不要为验收中断当前会话。
- P5 在 Windows 回归 A01～A26，核实双平台正式发布包、下载链接与双语说明。
