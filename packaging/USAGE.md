# Geekworm Mail 使用手册

首次使用请按[安装指南](INSTALL.md)配置邮箱，也可以直接查阅[常用服务器地址及 Gmail 示例](INSTALL.md#常用邮箱服务器速查)。日常使用只需打开已接入的 AI 客户端。启动客户端不会主动同步邮件。

## 常用说法

| 可以直接告诉 AI | 对应工具 |
| --- | --- |
| 拉一下收件箱的新邮件，按时间倒序列出 | `mail_search`，开启 latest |
| 只在已缓存的邮件中搜索 X1017 和 CRC | `mail_search` |
| 展开第 2 封邮件，包含引用 | `mail_get` |
| 查一下这封邮件的往来记录，看是否有人回复 | `mail_thread`，只能看到当前账号可见的记录 |
| 把这封邮件的 PDF 保存到指定目录 | `mail_media` |
| 拟一份英文回复，加上我的签名，先预览，不发送 | `mail_send`，预览模式 |
| 查看同步进度和已覆盖的时间范围 | `mail_sync`，状态模式 |

签名由 AI 在拟稿时合并，程序按预览内容发送。预览时检查实际收件人、抄送、附件和签名。提交结果未知时先核实，避免重复发信。

## 命令提示符（CMD）

运行 `geekworm-mail --help` 查看中文帮助，运行 `geekworm-mail search --help` 查看搜索参数。`geekworm-mail search X1202` 只查缓存，`geekworm-mail search --latest` 拉取新邮件。

从 0.5.0 起，`--help`、`--version`、`--check`、`--status`、`--register`、`--unregister` 和 `--uninstall` 默认显示文本。脚本读取原有 JSON 时请追加 `--json`，例如 `geekworm-mail --status --json`。邮件命令和 `--mcp-config` 仍返回 JSON。`send --json draft.json` 中的参数仍用于指定预览文件。

### 客户端管理

| 命令 | 操作 |
| --- | --- |
| `geekworm-mail --register codex` | 写入 CODEX_HOME 下的 config.toml，默认位于用户目录的 .codex |
| `geekworm-mail --register workbuddy` | 写入用户目录的 .workbuddy/mcp.json |
| `geekworm-mail --unregister codex` / `--unregister workbuddy` | 仅移除该客户端中匹配本程序的 geekworm_mail |
| `geekworm-mail --status` | 查看当前版本、程序路径、用户 PATH 和两份用户级配置 |
| `geekworm-mail --uninstall` | 预览程序卸载，核对后追加 `--confirmed` 执行，详见[安装指南](INSTALL.md#取消注册和卸载) |

这些命令无需邮箱配置，不触发同步。状态值 registered 表示启动参数匹配，disabled 表示已禁用，absent 表示未配置，conflict 表示同名配置与当前启动参数不一致，invalid 表示无法安全读取配置。userPath 为 null 时无法核实用户 PATH。实际连接请在客户端检查。项目级配置不在操作范围内。

遇到 CLIENT_ENTRY_CONFLICT 请检查原路径，使用旧版所在目录取消注册或在客户端手工移除旧项。遇到 INVALID_*_CONFIG、UNSUPPORTED_*_CONFIG 或 CLIENT_CONFIG_CHANGED 时先检查原文件，避免并发编辑。EXE_BUSY 表示需先退出正在使用程序的客户端。卸载中断时可能已有部分变更，请重新核对状态和预览。

### 常用检查

双击 `install.exe`，选择目标目录并确认安装后，在新开的 CMD 中执行以下命令。

```cmd
where.exe geekworm-mail
geekworm-mail --version
geekworm-mail --mcp-config
geekworm-mail --check
```

`--mcp-config` 直接返回客户端配置 JSON，无需邮箱配置，不登录、不同步、不写入客户端设置。独立版使用 EXE 绝对路径，轻量版使用 node.exe 和 CJS 绝对路径。便携模式在解压目录运行同样的命令。

如已配置账号，在 CMD 中运行 `geekworm-mail --credential a@example.invalid set` 可隐藏输入专用密码。替换为自己的账号，按 Enter 保存或 Esc 取消。安装、隐藏输入和凭据读写均不需要 PowerShell。

## PowerShell 命令（可选）

在安装目录打开 PowerShell，先设置程序路径。示例中的邮箱、日期、目录及 REF1 等占位符请换成实际值。

```powershell
$mail = if (Test-Path .\geekworm-mail.exe) { '.\geekworm-mail.exe' } else { '.\geekworm-mail.cmd' }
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

常规设置见[安装指南](INSTALL.md)。高级用户仍需保留完整 INI 模板，仅将 email 与 password 的值留空，在安装目录创建只含账号设置的 accounts.json。保存下方示例并替换邮箱、服务器和端口后，在同一个 PowerShell 窗口运行以下命令。隐藏提示出现后输入专用密码，按 Enter 保存。不要将密码写进 JSON。

```powershell
& $mail --configure .\accounts.json
& $mail --accounts
& $mail --credential a@example.invalid set
```

以下操作供本机使用，不注册额外 MCP 工具。配置文件采用 UTF-8 JSON 数组，例如：

```json
[
  {
    "address":"a@example.invalid",
    "name":"Demo",
    "default":true,
    "imap":{"host":"imap.example.invalid","port":993,"security":"ssl"},
    "smtp":{"host":"smtp.example.invalid","port":587,"security":"starttls"}
  }
]
```

- `geekworm-mail.exe --configure accounts.json` 校验并替换整份启用列表，至少保留一项。每个账号都要填写 imap、smtp，各含 host、port 和可选的 security（ssl 或 starttls）。include、exclude 为文件夹名数组。配置禁止包含密码。include 指定允许同步的文件夹，exclude 优先排除。cc 为默认抄送，aliases 为本人别名。
- `--accounts` 查看已启用配置。未列入新配置的账号停用，保留历史缓存和加密凭据，按原地址恢复后原引用可用。如需清除密码，请在停用前执行清除。
- `--credential a@example.invalid set` 仅在本机交互终端隐藏录入客户端专用密码，Esc 取消。`--credential a@example.invalid clear` 清除。修改服务器、端口或加密方式后须重新设置凭据。通过 JSON 管理账号时，请将 INI 的 email 和 password 都留空。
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
- 保存草稿使用 `send --draft ID --confirmed` 或 `mail_send` 的 `mode=draft`、previewId、confirmed=true。先按发信流程生成并核对预览。草稿只写入 IMAP 草稿箱，不调用 SMTP。保存后，原预览不能再提交发信。需要发信时重新预览。
- `get REF --max-chars 32000 --offset 0` 对应 mail_get 的 maxChars、offset。文本、HTML 分别返回 lengths 和 nextOffset。默认每段 32000 字符，整批最多 200000 字符，truncated 为真时单独续读对应格式。搜索返回匹配总数、未读数和星标数，均以本机缓存范围为准。
