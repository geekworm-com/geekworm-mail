# Mac mini M4 开发交接（接手后可删除）

P1 已完成（`98d696e`），Windows 0.10.4 回归测试通过。下一步只做 **P2 macOS 核心**，目标版本 0.11.0。

先读 [AGENTS.md](AGENTS.md) 和[技术设计](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)第 2.3、7 节。

1. 检查 Node.js 22.23.4+、SQLite 和 FTS5，运行 `npm ci`。现有构建默认调用 Windows 编译器，从 `packaging/build.cjs` 和 `tsconfig.json` 的 `@platform/*` 入手，保留 Windows 原构建路径。
2. 实现 macOS 数据目录、`config.json`、`--init` 和 `--credential`。按账号保存 Base64 编码的客户端密码，目录权限 0700、文件 0600。不做 GUI 或 Keychain。
3. 单独设计跨进程预览保护。用模拟数据验证[需求说明](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md)中的 M01、M02、M05。M05 通过前禁止开放提交，不发真实邮件。

保持九项邮件工具和数据库结构不变。安装、升级和客户端注册留到 P3。
