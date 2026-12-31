# Geekworm Mail 0.13.0 工具发现联调

本阶段提供 macOS 独立开发版，兼容现有 13 个工具，未拆分读写。解压后在开发包目录运行，使用支持 SQLite 和 FTS5 的 Node.js 22.23.4 以上版本。无需安装或注册。

```sh
shasum -a 256 -c SHA256SUMS
app="$PWD/geekworm-mail.cjs"
data="$(mktemp -d)"
node "$app" capabilities
node "$app" --data-dir "$data" --mcp-config
node "$app" --data-dir "$data" account list
```

以上示例创建空的临时测试目录。宿主应为每个测试用户固定独立绝对路径，将生成的 command 与 args 原样用于对应 MCP 进程。管理命令使用相同目录。不要回退到默认目录。已启动的旧程序需要重新连接。账号增删、停启无需重启。

## 发现契约

- 从 capabilities 的 data 读取 version、apiVersion、toolSchemaVersion、toolSchemaHash、tools、commands 和 features。此次 apiVersion 保持 1，首次提供 toolSchemaVersion 1、features.toolAnnotations 与 features.toolSchemaHash。发现能力不需要账号，不访问网络。
- apiVersion 表示程序接口兼容性。增加兼容字段、可选参数、命令或工具时更新能力列表，保留版本号。删除接口、改变字段类型、收紧必填条件等不兼容变化须递增。客户端应忽略未知的可选字段。
- 工具定义发生变化时递增 toolSchemaVersion，更新 tests/discovery.mjs 中的版本和摘要基线。toolSchemaHash 采用 sha256: 加 64 位小写十六进制。不要使用程序版本或安装路径推断工具定义。
- 摘要仅取 tools/list 的 name、description、inputSchema、存在时的 outputSchema 和 annotations。按 name 升序排列工具，递归按 JavaScript 默认字符串顺序排列对象键，保留嵌套数组顺序。使用不带空白的 JSON.stringify 序列化，按 UTF-8 计算 SHA-256。工具列表顺序、目录和账号信息不参与摘要。
- 建议把摘要和清单版本与对话实际加载的工具定义一起保存。恢复对话或更换程序后重新查询。旧记录缺摘要、版本或摘要不同、收到 notifications/tools/list_changed 时重新发现。若宿主无法刷新旧对话的工具，提示重连或新建对话。不要将新进程的摘要直接写回仍使用旧定义的对话。

## 审批联调

声明是工具级提示，不改变宿主审批策略和邮件提交授权。只读工具省略只对写操作有意义的 destructiveHint 和 idempotentHint。

| 工具 | readOnlyHint | destructiveHint | idempotentHint | openWorldHint |
| --- | --- | --- | --- | --- |
| mail_accounts、mail_get、mail_thread | true | 省略 | 省略 | false |
| mail_media | false | false | true | true |
| mail_search、mail_stats、mail_sync、mail_flags、mail_folder、mail_move、mail_delete、mail_draft、mail_send | false | true | false | true |

三个只读调用按当前配置和 IMAP 来源验证，使用只读数据库连接，不导入临时密码或修复缓存。数据库缺少必要字段时 get 和 thread 返回 CACHE_UPGRADE_REQUIRED。用同目录 CLI 的 account list 完成常规初始化后重试。进程启动时可能创建目录，Windows 保留已有的启动凭据导入。SQLite 可能管理 WAL 共享内存文件。

用隔离测试账号比较以下场景。记录宿主版本、会话新旧、工具、脱敏参数、是否审批、是否实际执行、结果或错误码。请勿附密码、原信或真实附件。

1. 空目录执行 mail_accounts。用合成缓存的 ref 执行 mail_get 和 mail_thread。
2. 对照 mail_search 与 mail_stats 的 latest=false 和 latest=true。后者可能联网、更新缓存和按配置清理过期副本。静态提示相同。
3. 对照 mail_sync 的 status 和 incremental，以及 mail_flags 的 get 和修改预览。混合工具统一按可写声明。联调不必提交修改或投递。
4. 对照旧版 0.12.1 对话与新版新建会话，确认缺少摘要时会刷新定义，重连相同开发版时摘要稳定。

汇总阻塞的只读场景后再决定 P5，当前不增加工具。签名、回复习惯与业务规则继续交由 Skill 或外部文件维护。
