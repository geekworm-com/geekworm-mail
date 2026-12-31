# Geekworm Mail 使用手册

首次使用请按[安装指南](INSTALL.md)配置邮箱，也可以直接查阅[常用服务器地址](INSTALL.md#常用邮箱服务器速查)。日常使用只需打开已接入的 AI 客户端。启动客户端不会主动同步邮件。

## 常用说法

| 可以直接告诉 AI | 对应工具 |
| --- | --- |
| 拉一下收件箱的新邮件，按时间倒序列出 | `mail_search`，开启 latest |
| 只在已缓存的邮件中搜索 X1017 和 CRC | `mail_search_local` |
| 展开第 2 封邮件，包含引用 | `mail_get` |
| 查一下这封邮件的往来记录，看是否有人回复 | `mail_thread`，只能看到当前账号可见的记录 |
| 把这封邮件的 PDF 保存到指定目录 | `mail_media` |
| 拟一份英文回复，加上我的签名，先预览，不发送 | `mail_send`，预览模式 |
| 查看同步进度和已覆盖的时间范围 | `mail_sync`，状态模式 |

签名由 AI 在拟稿时合并，程序按预览内容发送。预览时检查实际收件人、抄送、附件和签名。提交结果未知时先核实，避免重复发信。

## 命令提示符（CMD）

运行 `geekworm-mail --help` 查看中文帮助，运行 `geekworm-mail search --help` 查看搜索参数。`geekworm-mail search X1202` 只查缓存，`geekworm-mail search --latest` 拉取新邮件。

从 0.5.0 起，`--help`、`--version`、`--check`、`--status`、`--register`、`--unregister` 和 `--uninstall` 默认显示文本。脚本读取原有 JSON 时请追加 `--json`，例如 `geekworm-mail --status --json`。邮件命令和 `--mcp-config` 仍返回 JSON。`send --json draft.json` 中的参数仍用于指定预览文件。

静默安装、注册、状态检查和卸载见[安装指南](INSTALL.md#让-ai-安装)。日常使用时请在新开的 CMD 中运行下方命令。

如已配置账号，在 CMD 中运行 `geekworm-mail --credential a@example.invalid set` 可隐藏输入专用密码。替换为自己的账号，按 Enter 保存或 Esc 取消。安装、隐藏输入和凭据读写均不需要 PowerShell。

## PowerShell 命令（可选）

在安装目录打开 PowerShell，先设置程序路径。示例中的邮箱、日期、目录及 REF1 等占位符请换成实际值。

```powershell
$mail = '.\geekworm-mail.cmd'
& $mail --help
& $mail --mcp-config
& $mail --check
```

## 按需同步

配置账号并在本机设置凭据后，可用以下 PowerShell 命令。多账号时可追加 `--account a@example.invalid`。首次试用建议先限定 INBOX。

```powershell
& $mail sync status
& $mail sync incremental --folder INBOX --limit 20
& $mail search --latest
& $mail search CRC --include-deleted
& $mail sync backfill --from 2025-01-01 --until 2025-02-01
```

- `sync` 默认仅查本地状态。普通搜索和 `get` 也不联网。`get <ref> --raw` 额外返回缓存的邮件头和 HTML。MCP 对应 mail_sync 的 mode、folder、limit、from、until，mail_search 的 latest、folder、includeDeleted 和 mail_get 的 raw。
- 首次增量默认最近 365 天（historyDays 可调），默认跳过垃圾邮件、废纸篓、草稿和 All 特殊文件夹。补录按 IMAP 收件日期，含 from，不含 until。补录不会推进增量 UID。只读取正文和附件信息，不批量下载附件或 EML。
- 单次默认处理 50 封待下载邮件，可设 1～500，时间预算约 60 秒。若达到上限，重复相同命令继续。部分完成时 CLI 返回非零退出码，查看 data.errors、文件夹 pending 和 gaps。已入库正文可以继续查询。查询缓存成功不代表覆盖了整个邮箱，实际范围见 sync status 的 covered。
- 同账号同时只允许一个同步任务，异常退出后锁最长约 180 秒失效。每次扫描文件夹的 UID 并分批核对缓存标记，缺失 UID 再次确认后才标记删除。旧 UIDVALIDITY 引用保留并标注 stale。默认保留删除记录，配置 deletedRetentionDays 为正整数后，仅在整个账号增量成功后清理到期本地记录，不删除共享附件文件。

## 搜索、阅读和会话

`search`、`thread` 及对应 MCP 工具的条目从 0.10.0 起用 `preview` 替代 `summary`。它是同步时保存的纯文本正文前 240 个字符，短邮件返回全部，空正文返回空字符串。关键词仍搜索完整正文。需要概括时由 AI 客户端按需读取全文并生成摘要，摘要不写入数据库。

`search`、`get`、`thread` 及对应 MCP 工具返回 `priority`。同步时在本地数据库记录该值，已有缓存首次打开时自动补齐，不必联网重收。按 Importance、Priority、X-Priority、X-MSMail-Priority 顺序取首个可识别值，返回 `high`、`normal`、`low` 或 `null`（未标注）。X-Priority 1–2 为高，3 为普通，4–5 为低。参见[邮件头映射](https://learn.microsoft.com/en-us/openspecs/exchange_server_protocols/ms-oxcmail/2bb19f1b-b35e-4966-b1cb-1afd044e83ab)。星标 `flagged` 和业务紧急程度独立。工具保留原有排序和分页，Skill 拉完各页后再按优先级整理新邮件清单。

结果中的 ref 对应固定邮件副本，选择清单第几封时请使用该行的 ref。

```powershell
& $mail search X1017 CRC --match all --folder INBOX --limit 20
& $mail search TB-20719 --field subject --from 2026-01-01 --until 2027-01-01
& $mail search --reply-to buyer@example.invalid --unread --has-attachment
& $mail search --latest --folder INBOX
& $mail get REF1 REF2 --hide-quotes --headers
& $mail thread REF1 --limit 20
```

- MCP 对应 mail_search、mail_get 和 mail_thread。CLI 参数名在 MCP 中改用小驼峰，如 replyTo、hasAttachment、includeDeleted。单关键词用 query，多个用 keywords 数组，match 可选 all 或 any，field 可选 subject、body 或 both。sender 查 From，recipient 查 To 和 Cc，replyTo 查回复地址，缺失时查发件人。flagged 查星标。日期按本机时区，支持带偏移量的时间，区间含起点不含终点。
- total 是本地命中数，count 是本页条数，默认 50、最多 200。带回相同筛选和 nextCursor（CLI 用 --cursor，MCP 用 cursor），中途新增的邮件留到下一轮。若收到 RESULT_CHANGED_REFRESH，说明状态或记录已变，请从第一页重查。查看 gaps、coverageKnown 和同步状态确认本地覆盖范围，必要时按缺口补录。索引表缺失时，全文查询可从本地正文重建。
- 仅 --latest 触发新信同步。无其他筛选的完整最新清单按账号和文件夹范围记住查看进度，翻到最后一页才推进。普通搜索、手动同步和补录均不推进。查看全部缓存时去掉 --latest。
- get 用 ref 或 refs 数组，一批最多 50 封。format 可选 text、html 或 both。hideQuotes 仅在纯文本中尝试折叠常见引用，去掉后查看完整原文。headers 附原始邮件头。批量操作逐项返回结果。
- thread 用 ref，按时间列出当前账号可见的引用链及各副本。unresolved 标记缺失或存在歧义的标识。相同主题不自动合并。未找到回复只能说明当前可见范围内没有证据。

## 附件与原件

```powershell
& $mail media REF1 --part 2 --dir "D:\邮件 导出"
& $mail media REF1 --part eml
```

mail_media 输入 ref 和字符串 part，从 get 的 attachments 中按名称或 cid 选择 part。eml 取原始邮件字节。省略 dir 时仅返回缓存路径。导出目录必须已存在且为绝对路径，同名文件会返回 FILE_EXISTS。普通附件按解码内容的 SHA-256 共享缓存。原件按副本分别保存。已删除且没有缓存的原件返回 ORIGINAL_UNAVAILABLE。

## 预览与发送

- `reply`、`replyAll` 和对应草稿默认 `quote=true`。`body` 只填写新增正文和签名。程序从原账号的 `ref` 读取该封完整正文，保留其中已有的历史引用，不额外拼接整个会话。引用头包含 From、Date（本机时间）、To、可选 Cc 和 Subject，不加入密送字段。新增收件人也能看到历史内容，确认前请检查。
- 关闭正文引用使用 `{"action":"reply","ref":"实际引用","body":"Thank you.","quote":false}` 或 `geekworm-mail send --json draft.json --no-quote`。仅在预览时设置，仍使用有效的原始会话标识。新建邮件不引用。
- HTML 和 Markdown 在同一封邮件中提供 HTML 和纯文本正文。纯文本邮件用 `>` 标记引用，不嵌入原图片。预览中 `body` 为输入，`text` 和可选 `html` 为最终正文。签名由调用方提供一次。
- HTML 引用保留常用段落、表格、链接和嵌套引用，去除脚本、原始样式、远程图片等。只为引用中的 CID 图片读取缓存或按需下载，支持 PNG、JPEG、GIF、WebP。最多处理 12 个不同 CID，传输部件上限 7 MiB，解码后每张最多 5 MiB，合计最多 10 MiB。普通附件不会自动附上。
- 检查 `quote`、`quotedImages`、`omittedImages` 和 `warnings`。图片缺失、外链、类型不符或超限时以占位符代替，预览提示原因。`QUOTE_BODY_MISSING` 或 `QUOTE_TOO_DEEP` 时先核对原件，必要时明确选择不引用。确认后正文或图片变化会阻止提交，须重新预览。

CLI 用 `send --json draft.json` 只预览。MCP 用 mail_send，默认 mode 为 preview。以下是 UTF-8 草稿示例，地址和路径需替换为本次实际选择的值。

```json
{
  "action": "new",
  "account": "a@example.invalid",
  "to": ["buyer@example.invalid"],
  "cc": [],
  "subject": "Product information",
  "format": "markdown",
  "body": "Please see the attached guide.",
  "attachments": [{"path":"D:\\邮件 导出\\guide.pdf"}]
}
```

- action 选 reply 或 replyAll 时提供原信 ref，默认采用原信账号和 Reply-To，缺失时回退到 From。多目标或异常目标需明确给出 to。回复全部排除本人及 aliases。显式的 cc 数组替代默认抄送，空数组取消抄送。bcc 只接受本次指定的地址。
- format 支持 text、markdown 和 html。body 和 bodyFile 二选一。文件均需绝对路径，包括已缓存附件。可用 name 指定原名。内嵌图在附件上设置 cid，正文引用对应的 cid:值。预览与提交均读取本地文件，确认期间不要修改或移动文件。
- 核对发件账号、收件范围、主题、最终正文、附件和警告。**仅在用户明确批准这份预览后**才可执行 `send --submit PREVIEW_ID --confirmed`。MCP 提交只传 mode=submit、previewId 和 confirmed=true。调用方负责取得用户授权，预览编号本身不能证明授权。预览由当前 Windows 用户 DPAPI 保护，有效期 30 分钟。内容变动、过期或升级后必须重新预览。
- 发送结果中的 `smtpCode` 和 `smtpResponse` 来自服务器回执，响应文本最多保留 512 个字符。认证失败只报告可用的状态码。部分接受时，顶层状态码对应正文提交，`rejectedDetails` 列出被拒地址及各自的回执。未收到最终回执时不推测成功码。
- delivery 为 accepted 表示 SMTP 接受，最终送达情况未知。partial 要逐项核对 accepted 和 rejected。unknown 表示结果未知，不得自动重发。相同预览跨进程只提交一次。sentCopy 独立报告副本核验结果，未找到副本时不会自动补发或追加。提交记录保存在用户数据目录 tmp 中，含投递状态和地址，请勿手动删除防重记录。

## 多账号和高级配置

执行 `geekworm-mail --settings` 打开邮箱管理。参见[双邮箱模板和登录检查](INSTALL.md#邮箱配置)。执行 `--help --json` 查看命令清单。

- `--init` 在程序旁创建 config.json，已有文件时退出。仅确认需要重置时使用 `--init --force`，程序先备份原文件。
- `accounts` 数组决定启用列表。每个对象包含 email、password、default、imap、smtp。可选 name、aliases、cc、include、exclude、historyDays 和 deletedRetentionDays。include 和 exclude 是文件夹名数组，排除优先。cc 为默认抄送，aliases 为本人别名。
- `--accounts` 列出已启用账号。移除账号保留历史缓存和加密凭据。要清除密码，在移除前执行 `--credential a@example.invalid clear`。
- `--credential a@example.invalid set` 在本机终端隐藏录入，Esc 取消。更改邮箱、服务器、端口或加密方式后重新输入密码。
- `--check` 测试所有账号登录，`--check --account a@example.invalid` 只测试一个，均不收发邮件。
- `search CRC --account a@example.invalid` 按账号查询缓存，默认每页返回 50 条。`get <ref>` 读取一条副本，引用本身指定账号。多个账号无默认时须明确查询账号。命令参数中不可包含密码。
- AI 客户端按[安装指南](INSTALL.md)选择对应启动方式。对应 mail_search 输入 query 和可选 account，mail_get 输入 ref 和可选 account。业务成功为 status=ok 和 data，错误为 status=error 和 code。CLI 业务错误退出码 1。部分结果标为 partial，退出码 1，检查明细后再决定后续操作。


## 邮件与文件夹管理

先用 `folder list` 或 `mail_folder` 的 `action=list` 读取服务器实际路径。以下每组写入操作先预览，核对账号、目标、邮件数量和具体邮件后，将 ID 换成本次预览编号再确认。不要整段运行。

```text
folder create --destination "After Sales"
folder --submit ID --confirmed

folder rename --source "After Sales" --destination Support
folder --submit ID --confirmed

move REF1 REF2 --destination Support
move --submit ID --confirmed

delete REF1 REF2
delete --submit ID --confirmed
```

- MCP 用 `mail_folder` 的 action、source、destination 或 `mail_move` 的 refs、destination 和 `mail_delete` 的 refs。确认时对同一工具只传 `mode=submit`、`confirmed=true` 和 previewId。管理预览有效期 15 分钟，仅能执行一次。
- 每批 1 至 50 封同账号邮件。成功后使用 results 中的 newRef。删除仅移到回收站。恢复时用新引用执行 move，指定 INBOX 或其他目标。可以用 `search --latest --folder Trash` 显式查询回收站，将 Trash 换成实际路径。默认检索隐藏回收站，账号的显式包含和排除规则仍有效。
- 文件夹仅支持已有父路径下的创建和普通叶子目录改名。系统目录、存在子目录或被同步配置直接引用的目录不可重命名。不能删除文件夹。
- 若缺少 MOVE 则停止。服务器未返回 COPYUID、连接中断或本地提交异常时，先检查源和目标目录，再决定如何继续。批量操作可能部分完成，勿重试整批。
- 保存服务器草稿改用 `draft create --json message.json`，确认后 `draft --submit ID --confirmed`。原预览不能用于发信。

- `get REF --max-chars 32000 --offset 0` 对应 mail_get 的 maxChars、offset。文本、HTML 分别返回 lengths 和 nextOffset。默认每段 32000 字符，整批最多 200000 字符，truncated 为真时单独续读对应格式。搜索返回匹配总数、未读数和星标数，均以本机缓存范围为准。

## 0.12.0 新增操作

- 管理账号见[本地集成接口](../docs/ACCOUNT-API.md)。模型用 mail_accounts 查询 list 或 status，无密码管理权限。
- 使用 `flags get REF`、`flags listLabels` 查询缓存。写入动作 markRead、markUnread、star、unstar、addLabel、removeLabel 接受一至五十个同账号引用。例如 `flags addLabel REF --label pending`，预览后 `flags --submit ID --confirmed`。标签采用标准 IMAP Keyword，使用不含空格的 ASCII 名称。通过 `search --label pending --read --unflagged` 筛选。
- `stats --today --group-by domain` 查询本地统计。可选 folder、label、sender、domain 分组及 --from、--until、--account、--folder、--latest。以副本计数。检查 coverageComplete、gaps、unknownRole 和 unknownLabels，勿将缓存缺口当作零。
- `draft list`、`draft get REF`、`draft update REF --json changes.json`、`draft delete REF` 均使用草稿引用。写入须确认。MCP 用 mail_draft，action 为 list/get/create/update/delete，account 和草稿 ref 在顶层，create/update 把邮件字段放进 message，回复类型及原信 ref 在 message 内。更新保留原附件，新附件追加。删除移至回收站。发送用 mail_send 的 action=fromDraft 和最新 ref 重新预览。
- 转发预览示例 `{"action":"forward","ref":"原信引用","to":["user@example.invalid"],"body":"请协助核对","includeAttachments":true}`。默认含普通附件，改为 false 可排除。仅在任务已授权的邮件、收件人和内容范围内允许自动核对预览并提交。服务器结果未知时先核实。
- `doctor` 默认离线，--online 追加登录检查。`cache status`、`cache usage`、`cache verify`、`cache rebuild-index` 分别查看概况、空间、完整性或重建索引。清理先用 `cache clean-attachments --older-than 90d` 或 `cache clean-eml`，可选 --account。核对后用同一子命令追加 `--submit ID --confirmed`，提交时在线检查可恢复性，无法核实则保留。只处理本地缓存，不删除服务器邮件。

## 0.12.1 使用说明

- 独立目录请重新生成 `--mcp-config` 并重连，确认 args 中含有 `--data-dir` 及指定路径。停用账号可显式验连和改密，仍不能收发邮件。
- 更换 IMAP 主机、端口或连接方式后使用独立缓存。切回原服务器可继续原同步进度。只改密码或 SMTP 不影响缓存。
- 纯附件邮件可直接转发，默认包含原附件。回复仍需可引用正文。
- 按标签搜索、列举标签或按标签分组时，范围内有标签未知的旧记录会返回 partial 和 unknownLabels。未知记录不作为标签命中，空标签数组表示已知无标签。
- 清理附件或 EML 时，同一账号复用连接并按文件夹只读核验。停用、旧来源、已删除或无法完整验证的引用会保留对应文件。

## 0.13.0 本地只读查询

- 缓存搜索用 `mail_search_local`，统计用 `mail_stats_local`。沿用对应工具的筛选参数，省略 latest 字段。需要新邮件时使用原工具并明确指定 latest=true。
- 同步进度用 `mail_sync_status`，可传 account 和 folder。手动同步和补录仍用 mail_sync。
- 标记查询用 `mail_flags_get` 传 refs 数组。列出标签用 action=listLabels，可按 account 和 folder 限定。写入仍用 mail_flags。
- 本地数据可能不完整，请检查覆盖范围。缓存索引缺失时需通过 CLI 单独维护，查询不会自动修复。CLI 命令不变。
