# Geekworm Mail P0 技术可行性验证

**结论**　Windows x64 本机样包可行，建议进入 P1。已覆盖 P0 的核心技术路径，A01、A21、A22 仍需发布前复测。未连接真实邮箱，未提交邮件，也未向日常客户端注册样包。

[开发计划](../docs/Geekworm-Mail-V1.0-技术设计与开发计划.md) · 本地构建产物 `dist/geekworm-mail.exe` · [源文件](./main.ts) · [测试](./test.mjs) · [WorkBuddy 探测](./workbuddy.ps1)

## 样包范围

版本 0.0.0-p0.2，Windows x64，101,421,384 字节，未签名，仅用于验证。SHA-256 为 `11e21fe8bb86b3d537c80677b6f2e0df60b80990be90511ff23120a8f7deb2d2`。构建机 Node.js 24.14.1，EXE 内嵌 Node.js 26.15.1 Lithium。使用 TypeScript、esbuild、Node SEA、node:sqlite 和 MCP TypeScript SDK。构建依赖版本见锁文件。

仅 search 和 get 可查合成数据。其余四项为禁用的工具占位，调用返回 P0_DISABLED。独立测试库位于当前用户 LocalAppData 下的 Geekworm/Mail-P0，只有样本全文表。测试脚本另用 runs 下的隔离目录。正式三表、账号配置及 IMAP/SMTP 尚未实现。

## 实测记录

| 范围 | 结果与证据 | 尚未覆盖 |
| --- | --- | --- |
| A01 单文件 | TypeScript 类型检查、打包通过。将 EXE 复制到含中文和空格的隔离目录，从另一目录启动，子进程 PATH 只保留系统目录。帮助未创建数据库 | 当前机器已安装开发工具，仍需全新 Windows 标准用户环境复测 |
| A01 升级 | 在同一路径以 p0.1 建库，额外写入独立标记并修改样本正文，退出后用 p0.2 覆盖。标记及变更后正文均保留 | 两版共用相同结构。未验证结构迁移、占用、故障回退及未决投递 |
| A06 搜索预检 | FTS5 trigram 命中 X1017、CRC、X1202、TB-20719、测试邮件。两字词“读取”采用字面匹配。不存在的词返回空列表 | 一年数据量、分页与复杂筛选待测 |
| A18 凭据预检 | EXE 调用系统自带 Windows PowerShell，以当前用户 DPAPI 对随机 32 字节做两次独立进程加解密，密文不同于原文且解密一致。测试值只走管道 | 依赖系统 PowerShell 可用。未保存真实凭据，尚需验证持久化、跨用户隔离及受限电脑策略 |
| A22 双向读取 | 官方 SDK 客户端已验证六个名称，CLI 搜索后 MCP 读取修改过的正文，MCP 搜索后 CLI 读取结果一致。无效引用及禁用发送返回错误 | 未完成六项业务实现和全量一致性验证 |
| Codex | codex-cli 0.180.0-alpha.5.1 使用隔离 CODEX_HOME，app-server 的工具目录中发现六项 | 未操作日常桌面会话 |
| WorkBuddy | 5.9.3 随附的 CodeBuddy CLI 本地作用域配置直连成功。再通过只记录方法名与工具名的测试中继确认 tools/list 返回全部六项 | 独立运行内置 CLI 时有配置拉取 TypeError 警告，项目作用域首次探测未列出服务。未验证桌面端实际对话 |
| A21 截图路径 | 对本次对话曾粘贴的本机 PNG 做只读文件探测，读取 405,181 字节，未复制或上传 | 仅证明路径已提供时可读。未验证两个客户端自动传递路径、附件发送或收件。原附件清单保留待测 |

## 开发机复现

在 p0 目录用 PowerShell 运行，首次安装需访问 npm。下面操作会重新生成 dist 中的测试 EXE，关闭使用该样包的进程后再执行。

1. 安装锁定依赖用 `npm ci --ignore-scripts --no-audit`。类型检查与单文件构建用 `npm run build`。
2. `npm test` 验证两个版本、隔离缓存、搜索、DPAPI 和 SDK 互读。若已安装 Codex，可改用 `npm test -- --codex` 同时验证 app-server。
3. 本机 WorkBuddy 5.9.3 可另运行 `.\workbuddy.ps1`。测试配置仅写到 runs 临时用户目录，通过 monitor.cjs 观察 MCP 握手。随附 CLI 位置可能随安装版本调整。
4. 手动查看可执行 `.\dist\geekworm-mail.exe search CRC` 和 `.\dist\geekworm-mail.exe get p0-demo-001`。正式用户无需安装构建依赖。

## 后续

P1 优先完成正式三表、稳定引用与账号隔离，替换样本读写。保留本阶段单文件和双入口回归。正式发布前单独验证 Windows 干净环境、两个桌面客户端与升级回退。客户端工具发现成功不等于实际业务可用。
