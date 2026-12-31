# Geekworm Mail 快速安装

适用于 Geekworm Mail 0.13.0，Windows x64，.NET Framework 4.x。完整解压 `install.exe`、`geekworm-mail.cmd`、`geekworm-mail.cjs` 和 `INSTALL.md` 到同一目录。无需运行 npm install，也无需 PowerShell。

从 0.10.4 起，程序自动处理部分 Foxmail 邮件中声明为 UTF-8 的纯文本和 HTML 正文里的 CESU-8 代理对。无需配置。升级不会重写已缓存的正文，也无法从已保存的替换字符（�）推断原文。

## 安装 Node.js

1. 双击 `install.exe`。窗口标题显示安装包版本。安装器先检查 PATH 和常见安装目录，再检查当前用户的 WorkBuddy 目录 `%USERPROFILE%\.workbuddy\binaries\node` 及其 `versions\<版本>` 子目录，查找 Windows x64 Node.js 22.23.4 或更高版本，并在内存中创建 SQLite 数据库和 FTS5 索引。已有合适版本时直接进入目录选择。
2. 若 WorkBuddy 自带的 Node.js 版本过低，请保留该文件，单独安装兼容版本。环境不满足要求时，打开 [Node.js 官方下载页](https://nodejs.org/en/download)，选择 24 或更高的 LTS、Windows、x64、安装程序（.msi）。安装时保留 Add to PATH。安装器不会自行下载或更改 Node.js。
3. 回到提示窗口单击“重新检测”。如果仍未找到，打开新 CMD，运行 `where.exe node` 和 `node -v` 检查路径与版本，再重新打开安装器。版本或架构不符请改用上述 x64 版本。缺少 SQLite 或 FTS5 请修复或重装官方版本，无需安装数据库服务。
4. 使用 WorkBuddy 内置 Node.js 新注册时，客户端通过 `install.exe --mcp` 启动，每次自动查找可用版本，不弹出安装窗口。已有配置若指向失效的 Node.js 路径，请先在客户端移除该项，再重新注册。查看检测详情时，在解压目录的 CMD 运行 `install.exe --check --json | more`。`code` 标识结果，`node` 包含路径、版本、架构及 SQLite、FTS5 检查结果。此检查不安装、不连接邮箱。`geekworm-mail --check` 才会检查邮箱登录。

## 让 AI 安装

把 ZIP 完整解压到一个单独的文件夹，将本文件的本机路径发给能访问这台 Windows 电脑的 AI。可直接复制下面这段话，按需将 Codex 换成 WorkBuddy。

> 请阅读解压目录中的 INSTALL.md，安装 Geekworm Mail 并注册到 Codex。保留现有邮箱配置，不读取密码，不收发邮件。完成后告诉我安装路径、版本和注册状态。

### AI 执行步骤

1. 只执行用户明确要求的安装和注册。使用用户指定的本地发布包，核实来源和版本。若只有文档副本，先定位同版本的解压目录。不要运行来源不明的安装器，也不要把仓库源码目录当作发布包。
2. 检查当前 Windows 用户的安装情况。在解压目录以外运行 `where.exe geekworm-mail`，并检查建议目录以定位原程序，使用已知完整路径执行 `--status --json`。如果只要求注册且已安装，直接使用下文的客户端注册命令。升级 CJS 程序时沿用原目录，先让正在使用旧程序的客户端退出，勿强制结束进程。
3. 在解压目录启动 `install.exe --check --json`，等待进程退出并读取标准输出。仅在退出码为 0 且 `code` 为 `OK` 时继续。否则报告 `message`，按上方指南处理，不自动安装 Node.js。
4. 选择下方**一条**命令。默认安装到 `%LOCALAPPDATA%\Programs\Geekworm\Mail`。用户指定其他目录时加 `--dir` 和本机绝对路径。未指定注册客户端时仅安装。其他支持本地 stdio 的客户端见下文手动接入。
5. 等待安装器退出并检查退出码。在目标目录使用程序完整路径运行 `--version` 和 `--status --json`，核对版本、路径、用户 PATH 及目标客户端的 `registered` 状态。`userPath` 检查当前 Windows 用户保存的 PATH，`processPath` 检查运行命令的进程 PATH 是否包含程序目录。两者可能不同。安装后请新开终端复查。若在沙箱内执行，建议在桌面用户的 CMD 中运行 `geekworm-mail --status` 核实。注册成功仅表示配置已写入，请用户重启客户端后核对 9 个邮件工具。
6. 用 `geekworm-mail --help --json` 查询命令。便携目录缺少配置时可执行 `--init`，已有文件禁止自动重置。用户要求配置时启动 `geekworm-mail --settings` 让本人输入密码，窗口关闭后命令结束。不要读取或输出个人 config.json、凭据或完整客户端配置，不要求在对话中提供密码。安装无需运行邮件程序的 `--check`、同步、发信或安装 Skill。

### 静默安装命令

以下为 CMD 示例。`install.exe` 是 Windows 图形程序，使用 `start "" /wait` 等它执行完毕。AI 直接启动进程时可使用完整路径及参数并等待退出，无需 CMD 包装。

| 目的 | 在解压目录执行 |
| --- | --- |
| 仅检查环境 | `start "" /wait ".\install.exe" --check` |
| 仅安装 | `start "" /wait ".\install.exe" --silent` |
| 安装并注册 Codex | `start "" /wait ".\install.exe" --silent --register codex` |
| 安装并注册 WorkBuddy | `start "" /wait ".\install.exe" --silent --register workbuddy` |
| 自定义安装目录 | `start "" /wait ".\install.exe" --silent --dir "D:\Geekworm Mail" --register codex` |

CMD 中紧接着运行 `echo %ERRORLEVEL%` 查看结果。每次最多注册一个客户端。如需两个，安装后再单独注册另一个。

| 退出码 | 处理方式 |
| --- | --- |
| 0 | 请求的步骤已完成。仅检查环境时不会安装。 |
| 1 | 检查或安装失败。检查解压是否完整、Node.js、目录权限、版本混放和文件占用。 |
| 2 | 参数错误。检查 `--silent`、目录和客户端名称，勿重复指定参数。 |
| 3 | 程序已安装，注册未完成。先用目标目录中的 `geekworm-mail --status` 检查冲突或禁用状态。保留现有配置，解决后只需重新注册。 |


## 手动安装

1. 从可信来源下载对应版本，将整个 ZIP 解压到单独目录。升级时先退出已连接的客户端，勿直接解压覆盖原安装目录。
2. 双击 `install.exe`。窗口分行显示 Node.js 版本及来源、SQLite 版本和 FTS5 状态。鼠标停在 Node.js 一行可查看完整路径。安装位置默认填入建议目录 `%LOCALAPPDATA%\Programs\Geekworm\Mail`。可点“使用当前目录”原地安装，也可以浏览或输入其他绝对路径。“建议目录”可恢复默认值。
3. 选择仅本人可写的本机专用目录，避免公共下载目录、共享目录、磁盘根目录以及含分号或百分号的路径。
4. 按需勾选 Codex 和 WorkBuddy。新注册默认不勾选，绿色“✓ 已注册”表示已注册到当前目录，无需重复勾选。已有注册保持不变。这里显示的是配置状态，不能据此判断客户端是否已安装。默认勾选“安装完成后打开邮箱设置”。
5. 核对目录与版本后确认。根据目标目录中的程序和版本，按钮会提示安装、升级、重新安装或降级。安装器按需创建目录，更新程序和安装器，保留目标目录已有的 `config.json`。原地安装无需复制。目标目录会加入用户 PATH，重复安装不重复添加。取消或关闭确认窗口不会执行安装。

无需管理员权限。便携使用可以跳过安装，在解压目录中运行。安装器不会安装 Skill。临时解压目录和安装目录不同时，请在安装目录中配置和启动程序。

安装器只在目标缺少配置时生成 `config.json`。安装后可在开始菜单的 Geekworm Mail 文件夹中选择“邮箱设置”或“打开安装目录”。

重新打开命令提示符，运行 `where.exe geekworm-mail` 查看命令位置，再运行 `geekworm-mail --status`。若路径不对，检查用户 PATH 中的旧目录，必要时注销后重新登录。

程序按需在当前用户的 `%LOCALAPPDATA%\Geekworm\Mail\tmp` 下临时释放内置凭据组件，使用 Windows DPAPI 保护密码和操作预览。组件通过私有管道传递数据，结束后尝试删除临时程序。请保留系统安全策略。

- `CREDENTIAL_HELPER_FAILED` 表示组件无法运行。检查 .NET Framework、目录权限及应用控制策略，必要时联系管理员。
- `CREDENTIAL_DECRYPT_FAILED` 表示解密失败。核对 Windows 用户和电脑后再考虑重设密码。
- `CREDENTIAL_SAVE_FAILED` 表示凭据未保存。检查 DPAPI 和数据目录写权限。导入失败后及时清空 config.json 中残留的明文密码。

## 回复与优先级

回复默认在新正文和签名后附上原邮件，发送前核对引用及图片警告。要求“不引用原文”即可让 AI 在预览时设置 `quote=false`。CLI 可用 `geekworm-mail send --json draft.json --no-quote`。HTML 与 Markdown 在同一封邮件中附带纯文本版本。新邮件清单可让 AI 按 `priority` 将发件人标注的高优先级邮件排在前面。

## 邮箱配置

1. 双击安装目录中的 `geekworm-mail.cmd`，或执行 `geekworm-mail --settings`。首次打开时自动生成缺失的 `config.json`。
2. 点击“添加邮箱”。选择腾讯企业邮箱、Gmail、QQ、163、126 或自定义。逐项核对两个服务器的地址、端口和加密方式，再输入邮箱和专用密码。请勿把密码交给 AI。
3. 点击“测试连接”可在保存前验证 IMAP 和 SMTP。测试不保存编辑、不收发邮件。点击“保存”后，密码直接由 Windows DPAPI 加密保存，配置文件只保留空密码字段。保存本身不验证登录。
4. 重复添加其他邮箱，选中一个并点击“设为默认”。“编辑”时留空密码沿用已存凭据，修改地址或连接参数需重新输入。移除账号会停用该账号，保留本地缓存和加密凭据。

### 命令行与手动配置

在程序目录运行 `geekworm-mail --init` 可生成下方模板。文件写在程序旁，与终端当前工作目录无关。已有文件时命令停止。`--init --force` 会先备份可解析且不含待导入密码的配置，再重置。切勿把它当作升级步骤。

```json
{
  "accounts": [
    {
      "email": "",
      "password": "",
      "default": true,
      "imap": {
        "host": "imap.exmail.qq.com",
        "port": 993,
        "security": "ssl"
      },
      "smtp": {
        "host": "smtp.exmail.qq.com",
        "port": 465,
        "security": "ssl"
      }
    },
    {
      "email": "",
      "password": "",
      "default": false,
      "imap": {
        "host": "imap.gmail.com",
        "port": 993,
        "security": "ssl"
      },
      "smtp": {
        "host": "smtp.gmail.com",
        "port": 587,
        "security": "starttls"
      }
    }
  ]
}
```

每个账号独立设置服务器。空 email 的示例不会启用，请勿给它填写密码。可复制对象增加账号，启用的地址必须不同，最多一个 default 为 true。使用 UTF-8 JSON，不能加注释。建议保持 password 为空，用界面或 `geekworm-mail --credential a@example.com set` 隐藏输入。手动临时填写的密码会在成功导入后清空。

```cmd
geekworm-mail --accounts
geekworm-mail --check
geekworm-mail --check --account a@example.com
geekworm-mail search --account a@example.com --latest
```

`--check` 默认逐个检查所有启用账号，可加 `--json` 获取结构化结果。无默认账号且启用了多个邮箱时，查询请指定账号。

## 常用邮箱服务器速查

先核对两个服务器，再填写密码。以下是配置参考，各服务商的实际权限以邮箱后台为准。程序用完整邮箱地址作为用户名，IMAP 和 SMTP 共用一份密码。

| 邮箱 | IMAP 收件地址 | 端口 / security | SMTP 发件地址 | 端口 / security | 登录提示 |
| --- | --- | --- | --- | --- | --- |
| [腾讯企业邮箱](https://www.qi-qq.com/NewsDetail/7413390.html) | imap.exmail.qq.com | 993 / ssl | smtp.exmail.qq.com | 465 / ssl | 使用客户端专用密码 |
| [QQ 邮箱](https://www.niceggie.com/helpcenter/zh/ai-team/email-authorization/) | imap.qq.com | 993 / ssl | smtp.qq.com | 465 / ssl | 开启 IMAP/SMTP，使用授权码 |
| [网易 163](https://consumer.huawei.com/cn/support/content/zh-cn15872099/) | imap.163.com | 993 / ssl | smtp.163.com | 465 / ssl | 客户端授权码 |
| [网易 126](https://help.mail.126.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac286624f309a1a7089) | imap.126.com | 993 / ssl | smtp.126.com | 465 / ssl | 客户端授权码 |
| [阿里邮箱](https://help.aliyun.com/zh/document_detail/36576.html) | imap.qiye.aliyun.com | 993 / ssl | smtp.qiye.aliyun.com | 465 / ssl | 核对所属区域和企业客户端策略 |
| [Gmail](https://developers.google.com/workspace/gmail/imap/imap-smtp) | imap.gmail.com | 993 / ssl | smtp.gmail.com | 587 / starttls 或 465 / ssl | 仅适用于允许应用专用密码的账号 |
| [Outlook.com](https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com) | outlook.office365.com | 993 / ssl | smtp-mail.outlook.com | 587 / starttls | 官方要求 OAuth2，此版本不支持，仅供查阅 |

服务商如提供专属域名或区域节点，请以该邮箱后台说明为准。以上服务未逐一实测。暂不支持 OAuth 2.0、独立登录名或明文登录。

### 加密方式与升级

- `ssl` 表示连接伊始就使用 TLS。这里沿用客户端常见的设置名称，最低协议为 TLS 1.2。
- `starttls` 表示先询问服务器能力，再发出 STARTTLS 命令。TLS 握手与证书验证成功后才提交凭据。服务器拒绝升级或证书无效会中止登录。两种方式都保护客户端到邮件服务器的连接，不提供邮件正文的端到端加密。参见 [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html)。
- 每个账号的 imap 和 smtp 都必须明确指定 host、port（1 到 65535 的整数）和 security。修改参数后需重新提供专用密码。缺少配置时使用 `--init`，格式错误时先修正 JSON。
- 从 0.7.x 或更早版本升级需要重新配置，程序不读取或迁移旧格式。同一 Windows 用户可在 JSON 填回相同账号及服务器参数，password 留空复用原加密凭据。

## 接入 Codex 或 WorkBuddy

已通过静默安装注册的客户端不必重复注册。在安装目录新开 CMD，按需执行。请勿在客户端同时编辑配置。

| 命令 | 操作 |
| --- | --- |
| `geekworm-mail --register codex` | 写入 CODEX_HOME 下的 config.toml，默认位于用户目录的 .codex |
| `geekworm-mail --register workbuddy` | 写入用户目录的 .workbuddy/mcp.json |
| `geekworm-mail --unregister codex` / `--unregister workbuddy` | 仅移除该客户端中匹配本程序的 geekworm_mail |
| `geekworm-mail --status` | 查看当前版本、程序路径、用户 PATH 和两份用户级配置 |
| `geekworm-mail --uninstall` | 预览程序卸载，核对后追加 `--confirmed` 执行，详见[安装指南](#取消注册和卸载) |

这些命令无需邮箱配置，不触发同步。状态值 registered 表示启动参数匹配，disabled 表示已禁用，absent 表示未配置，conflict 表示同名配置与当前启动参数不一致，invalid 表示无法安全读取配置。userPath 为 null 时无法核实用户 PATH。实际连接请在客户端检查。项目级配置不在操作范围内。

遇到 CLIENT_ENTRY_CONFLICT 请检查原路径，使用旧版所在目录取消注册或在客户端手工移除旧项。遇到 INVALID_*_CONFIG、UNSUPPORTED_*_CONFIG 或 CLIENT_CONFIG_CHANGED 时先检查原文件，避免并发编辑。卸载中断时可能已有部分变更，请重新核对状态和预览。

### 手动接入

运行 `geekworm-mail --mcp-config` 生成含绝对路径且无密码的 JSON。每个客户端配置一次，共用同一份程序。将 `--mcp-config` 输出中的 `geekworm_mail` 项合并到 WorkBuddy 的 `mcpServers` 中，保留其他服务。Codex 使用 TOML，将输出的命令与参数分别填入仓库中的示例。更换目录或 Node.js 路径后重新生成。

在客户端添加本地 MCP 服务，名称填 `geekworm_mail`，传输方式选 STDIO。按 `geekworm-mail --mcp-config` 输出填写 command 和 args。

- [Codex 配置示例](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/codex.example.toml)
- [WorkBuddy 配置示例](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/workbuddy.example.json)

合并配置时保留已有服务。重连后应出现 17 个邮件工具。先试“查看邮件同步状态”，再试“拉一下收件箱的新邮件”。请保留发送确认，日常用法见[使用手册](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/USAGE.md)。

## 更新密码和排查问题

遇到错误时，先按提示处理。需要协助时请提供操作步骤和错误代码，无需提供邮箱密码、凭据文件或完整配置。

| 错误代码 | 如何处理 |
| --- | --- |
| `CLIENT_ENTRY_CONFLICT` | 运行 `geekworm-mail --status` 查看配置文件位置，核对客户端里已有的 geekworm_mail 启动路径。只在确认旧配置不再需要后移除它。 |
| `INVALID_CODEX_CONFIG` / `INVALID_WORKBUDDY_CONFIG` | 先备份客户端配置文件，检查 config.toml 或 mcp.json 格式和重复项。不要直接覆盖其他 MCP 配置。 |
| `INCOMPATIBLE_DATABASE` | 保留数据目录，改用与该数据库匹配的程序版本。重新填写密码无法解决此问题。 |

- **换密码**　重新填写同一邮箱和新专用密码，保存、关闭编辑器、双击。也可以直接在设置窗口中编辑并测试。密码在登录验证前更新，即使输入错误也会覆盖原凭据。更正后重复此步骤。已导入的账号无需为升级重填密码。
- **没有账号或缺少凭据**　检查 config.json 是否在程序目录，使用 --settings 添加或编辑邮箱。
- **登录失败**　核对邮箱、专用密码和相应协议权限。连接超时或证书异常时检查网络和系统时间。登录成功只证明服务器接受了身份验证。
- **导入失败**　检查文件夹写权限、文件是否被占用。未导入时可能留有明文，请立即检查并清空密码行。编辑器备份、磁盘历史或同步服务可能保留旧内容。不要共享填过密码的文件夹。需要避免明文落盘时，可使用[使用手册](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/USAGE.md)中的隐藏输入方式。
- **多账号**　同一 Windows 用户的多个客户端应指向同一安装目录，避免不同配置反复切换共享数据库中的启用账号。
- **配置生效**　打开设置、CLI 邮件命令、账号管理、MCP 启动和工具调用都会载入配置。仅打开设置不会连接邮箱。

## 升级与回退

等待任务结束，退出相关客户端，备份程序和配置。将新版解压到单独目录。原目录已有 CJS 程序时，选择原目录安装以保留 config.json。如果原目录有旧主程序 `geekworm-mail.exe`，安装器会拒绝覆盖。请先取消旧注册并卸载旧程序，或另选空目录并核对 PATH 和客户端注册路径。需要回退时，在数据库结构兼容的前提下恢复旧程序和配置。遇到 INCOMPATIBLE_DATABASE 请停用并联系维护人员。

数据和加密凭据位于 `%LOCALAPPDATA%\Geekworm\Mail`，请勿删除或随包转发。升级后重新预览尚未提交的邮件。对发送结果未知的邮件先核实，不要重复发送。

## 取消注册和卸载

仅断开一个客户端时用 `geekworm-mail --unregister codex` 或 `geekworm-mail --unregister workbuddy`。不会删除程序或影响另一个客户端。

1. 退出所有使用该程序的客户端，在安装目录打开 CMD，运行 `geekworm-mail --status` 核对程序位置。
2. 运行 `geekworm-mail --uninstall` 核对预览。检查 `unregister`、`removePath` 和 `removeFiles`，尤其注意同目录是否还有其他工具。
3. 确认后运行 `geekworm-mail --uninstall --confirmed`。仅移除匹配的用户级注册项、本目录的用户 PATH 条目和列出的程序文件。保留 config.json、个人数据、Skill、说明文件和其他客户端的配置。不会删除服务器邮件或整个目录。
4. 返回 `removed` 后重新打开 CMD 检查 PATH。卸载清理匹配的开始菜单快捷方式，保留用户配置、邮件数据和本机 Node.js。

## 0.12.0 程序接入

运行 `geekworm-mail capabilities` 查看功能。可在命令前加 `--data-dir <绝对路径>`，管理命令与 MCP 须使用同一目录。密码通过子进程私有标准输入提交，详见[账号接口](https://github.com/geekworm-com/geekworm-mail/blob/main/docs/ACCOUNT-API.md)。修改配置后下一次调用生效。升级后重连 MCP 并更新 Skill，保存服务器草稿改用 mail_draft。

从 0.12.1 起，`geekworm-mail --data-dir <绝对路径> --mcp-config` 生成的启动参数保留指定目录。曾用旧版生成独立目录配置的用户请重新生成、核对参数并重连 MCP。

## 升级至 0.13.0

升级前退出正在使用邮件工具的客户端，保留原安装包并备份数据。已有账号无需重新添加。升级后重连 MCP，核对 `geekworm-mail capabilities` 返回 version 0.13.0、apiVersion 1、toolSchemaVersion 2。应发现 17 个工具。旧会话仍显示 13 个时请刷新工具列表或重新打开会话。

本地搜索、统计、同步进度和标记查询分别使用 `mail_search_local`、`mail_stats_local`、`mail_sync_status`、`mail_flags_get`。这些入口只读缓存，原有工具和 CLI 命令保持兼容。需要拉取新邮件时使用 `mail_search` 并指定 latest=true。审批行为由客户端决定。
