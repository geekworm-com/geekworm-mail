# Mac mini M4 开发交接

## 0.13.0 P6 发布准备

P0～P5 已完成，详见[联调说明](docs/MCP-DISCOVERY.md)和[验收记录](docs/ACCEPTANCE.md)。本机开发入口为 `build/0.13.0-p5/macos/geekworm-mail.cjs`，用 Node 启动并指定独立目录。正式版仍为 0.12.1。未发布、未替换安装。P5 清单版本为 2，共 17 个工具，第二轮联调通过，停止拆分。审批接入与会话工具自动刷新由 Codex LAN 负责。保留 build/0.13.0-dev 中的第一轮开发版。

P6 候选程序提交 `4d15158`，双平台自动化回归与打包已通过。两份待发布 ZIP、SHA256SUMS 和发布说明 RELEASE.md 保存在本机 `build/0.13.0-p6/`。正式发布时核对摘要，将已验收的原包放入 dist，避免重新生成或覆盖。同步更新中英文 README 下载版本及直链，保留 releases/latest。发布后核对远端附件及校验值。

## 0.12.1 接手入口

- 递交代码见 `cdd6aad`。先阅读[账号接口](docs/ACCOUNT-API.md)和[回归记录](docs/ACCEPTANCE.md#0121-回归)。从 0.12.0 升级时，使用独立目录的宿主应重新生成 MCP 配置并重连。切换 IMAP 来源须重新查询，旧版已混合的历史记录无法自动拆分。
- 两平台的 npm test 均已纳入 stats-cache。macOS 正式包由 npm run package:macos 生成，Windows 包从 GitHub Actions 获取。测试使用隔离目录和合成数据。

## 0.12.0 历史交接

- 本版以[需求规格](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md)、[开发计划](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md#0120-开发计划)和[验收记录](docs/ACCEPTANCE.md#0120-验收计划)为准。下方 0.11.0 的九工具和 send 草稿模式只适用于旧包。
- 程序集成先读[账号管理接口](docs/ACCOUNT-API.md)。使用 capabilities 确认 apiVersion=1，管理与 MCP 启动传入相同 --data-dir。账号改动在下一次调用生效，更换目录或升级程序后重连。模型只查询账号摘要。宿主自行限制文件和进程访问。
- P0 为 `47bfd43`，程序实现 `67ce55c`，Windows 启动凭据导入修复及投递回归 `fa8acba`。运行 npm test，另可运行 node tests/stats-cache.mjs 检查双账号统计和缓存。实机 Codex 工具发现用 node tests/codex-macos.mjs，需已注册 0.12.0。
- 按版本保存正式 ZIP 于 dist，测试及打包中间文件放 build。0.12.0 在隔离目录验证安装和升级，未替换真实用户目录的安装。数据库压缩仍在 TODO。

## 0.11.0 历史交接

P4 已推送（`6770cd1`）。0.11.0 双平台自动化回归及打包已通过，详见[验收记录](docs/ACCEPTANCE.md)。Windows 包由 [GitHub Actions](https://github.com/geekworm-com/geekworm-mail/actions/runs/52752966238) 构建，macOS 包由 Mac mini M4 构建。

先读 [AGENTS.md](AGENTS.md)、[技术设计](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)第 2.3、7 节和[验收记录](docs/ACCEPTANCE.md)。

- 在 Mac 上执行 `npm ci` 和 `npm test`。测试使用隔离 HOME、CODEX_HOME、OpenSSL 和本机回环端口。单独构建使用 `npm run build:macos`。正式打包使用 `npm run package:macos`（包含回归测试）。Windows 继续用 `packaging/package.ps1`。两平台的正式 ZIP 均放在 `dist/`，中间文件保留在 `build/`。
- 按 [Mac 安装说明](packaging/macos/INSTALL.md) 验证下载后的首次打开、权限提示、安装与回退。安装默认不注册 Codex，不修改 shell 配置。注册和卸载应使用同一个 CODEX_HOME。凭据采用可逆 Base64，预览使用独立密钥。
- 本机已按用户要求保留安装和 Codex 注册，未配置真实邮箱。运行 `geekworm-mail --status` 核对状态。安装后可单独运行 `node tests/codex-macos.mjs` 通过真实 Codex app-server 复核九项工具。该检查依赖已安装的 Codex，不加入常规 npm test。
- M01～M06 结果见验收记录。用户确认本机双击 `install.command` 直接安装成功，未出现安全警告或额外授权提示。仍需核对干净环境首次安装和 Finder 冷启动后的桌面工具列表。当前客户端为 ChatGPT.app，自动化无法操作它。不要为验收中断当前会话。
