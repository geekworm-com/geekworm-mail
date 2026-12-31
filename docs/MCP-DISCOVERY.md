# Geekworm Mail 0.13.0 工具发现联调

本阶段提供 macOS 独立开发版，P5 保留原 13 项工具，新增 4 项，共 17 项。解压后在开发包目录运行，使用支持 SQLite 和 FTS5 的 Node.js 22.23.4 以上版本。无需安装或注册。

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

- 从 capabilities 的 data 读取 version、apiVersion、toolSchemaVersion、toolSchemaHash、tools、commands 和 features。此次 apiVersion 保持 1，toolSchemaVersion 升至 2，features.localReadTools、features.toolAnnotations 和 features.toolSchemaHash 均为 true。发现能力不需要账号，不访问网络。
- apiVersion 表示程序接口兼容性。增加兼容字段、可选参数、命令或工具时更新能力列表，保留版本号。删除接口、改变字段类型、收紧必填条件等不兼容变化须递增。客户端应忽略未知的可选字段。
- 工具定义发生变化时递增 toolSchemaVersion，更新 tests/discovery.mjs 中的版本和摘要基线。toolSchemaHash 采用 sha256: 加 64 位小写十六进制。不要使用程序版本或安装路径推断工具定义。
- 摘要仅取 tools/list 的 name、description、inputSchema、存在时的 outputSchema 和 annotations。按 name 升序排列工具，递归按 JavaScript 默认字符串顺序排列对象键，保留嵌套数组顺序。使用不带空白的 JSON.stringify 序列化，按 UTF-8 计算 SHA-256。工具列表顺序、目录和账号信息不参与摘要。
- 建议把摘要和清单版本与对话实际加载的工具定义一起保存。恢复对话或更换程序后重新查询。旧记录缺摘要、版本或摘要不同、收到 notifications/tools/list_changed 时重新发现。若宿主无法刷新旧对话的工具，提示重连或新建对话。不要将新进程的摘要直接写回仍使用旧定义的对话。

## 审批联调

声明是工具级提示，不改变宿主审批策略和邮件提交授权。只读工具省略只对写操作有意义的 destructiveHint 和 idempotentHint。

| 工具 | readOnlyHint | destructiveHint | idempotentHint | openWorldHint |
| --- | --- | --- | --- | --- |
| mail_accounts、mail_get、mail_thread、mail_search_local、mail_stats_local、mail_sync_status、mail_flags_get | true | 省略 | 省略 | false |
| mail_media | false | false | true | true |
| mail_search、mail_stats、mail_sync、mail_flags、mail_folder、mail_move、mail_delete、mail_draft、mail_send | false | true | false | true |

七个只读调用按当前配置和 IMAP 来源验证，使用只读数据库连接，不导入临时密码或修复缓存。数据库缺少必要字段时邮件内容查询 返回 CACHE_UPGRADE_REQUIRED。用同目录 CLI 的 account list 完成常规初始化后重试。进程启动时可能创建目录，Windows 保留已有的启动凭据导入。SQLite 可能管理 WAL 共享内存文件。

## P5 验收与复测

第二轮联调通过。Codex LAN 反馈 Codex CLI 0.179.0 在普通对话及项目对话中均允许四个新增查询免审批执行。实际策略由宿主决定。宿主已验证历史对话工具定义刷新方案。

程序版本仍为 0.13.0。重新启动测试进程后应看到 17 个工具，清单摘要为 `sha256:bee915d7b1f9f480adea2fb24d9f7eb291e2d2d21d62c9fa5273d881e5a5b009`。用隔离测试账号和合成邮件，记录每项实际审批次数、执行结果、网络连接和缓存变化。

| 工具 | 示例参数 | 预期 |
| --- | --- | --- |
| mail_search_local | `{"query":"X1202","limit":10}` | 与 mail_search 省略 latest 时一致，支持 cursor |
| mail_stats_local | `{"groupBy":"folder"}` | 只统计已缓存副本，检查 coverageComplete |
| mail_sync_status | `{"folder":"INBOX"}` | 与 mail_sync 的 status 一致，省略 folder 可查看全部 |
| mail_flags_get | `{"refs":["<搜索返回的 ref>"]}` | 默认 get，1～50 个同账号引用 |
| mail_flags_get | `{"action":"listLabels","folder":"INBOX"}` | 本地标签列表及未知数量，不传 refs |

搜索和统计必须省略 latest，包括 false。同步状态不接受 mode。标记查询不接受修改动作、mode、confirmed 或 previewId。缺少索引时需要全文索引的搜索返回 CACHE_INDEX_REPAIR_REQUIRED，单独用同目录 CLI 的 cache rebuild-index 修复。空闲数据库无写入，活跃 WAL 由 SQLite 协调读取。并发切换出现 CACHE_BUSY 时可稍后重查。

宿主负责审批接入和历史会话定义刷新。请对照原工具及 P4 历史会话验证新入口，不需要提交修改或投递。签名和业务规则继续由 Skill 或外部文件维护。
