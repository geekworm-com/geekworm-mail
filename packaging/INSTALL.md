# Geekworm Mail 快速安装

适用 Windows x64，需 .NET Framework 4.x。两个版本均可直接解压，无需运行 npm install。安装和使用均无需 PowerShell。静默安装命令适用于 0.7.0 及以上版本。

| 版本 | 运行环境 | 启动文件 |
| --- | --- | --- |
| standalone 独立版 | 内置 Node.js，不需要另装 | geekworm-mail.exe |
| lite 轻量版 | 需 Windows x64 Node.js 24 或更高版本，已测试 24.14.1 | geekworm-mail.cmd |

## 让 AI 安装

把 ZIP 完整解压到一个单独的文件夹，将本文件的本机路径发给能访问这台 Windows 电脑的 AI。可直接复制下面这段话，按需将 Codex 换成 WorkBuddy。

> 请阅读解压目录中的 INSTALL.md，安装 Geekworm Mail 并注册到 Codex。保留现有邮箱配置，不读取密码，不收发邮件。完成后告诉我安装路径、版本和注册状态。

### AI 执行步骤

1. 只执行用户明确要求的安装和注册。使用用户指定的本地发布包，核实来源和版本。若只有文档副本，先定位同版本的解压目录。不要运行来源不明的安装器，也不要把仓库源码目录当作发布包。
2. 检查当前 Windows 用户的安装情况。在解压目录以外运行 `where.exe geekworm-mail`，并检查建议目录以定位原程序，使用已知完整路径执行 `--status --json`。如果只要求注册且已安装，直接使用下文的客户端注册命令。升级时沿用原目录，先让正在使用旧程序的客户端退出，勿强制结束进程。
3. 在发布包目录执行 `install.exe --check` 检查环境。此命令不安装、不检查邮箱登录。Lite 需要 PATH 中的 Windows x64 Node.js 24 或更高版本。检查失败时停止并说明原因。
4. 选择下方**一条**命令。默认安装到 `%LOCALAPPDATA%\Programs\Geekworm\Mail`。用户指定其他目录时加 `--dir` 和本机绝对路径。未指定注册客户端时仅安装。其他支持本地 stdio 的客户端见下文手动接入。
5. 等待安装器退出并检查退出码。在目标目录使用程序完整路径运行 `--version` 和 `--status --json`，核对版本、路径、用户 PATH 及目标客户端的 `registered` 状态。当前终端可能仍使用旧 PATH。注册成功仅表示配置已写入，请用户重启客户端后核对 9 个邮件工具。
6. 告知用户自行完成下文的邮箱配置。不要读取或输出个人 config.ini、凭据或完整客户端配置，不要求在对话中提供密码。安装无需运行邮件程序的 `--check`、同步、发信或安装 Skill。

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
2. 双击 `install.exe`。窗口上方显示当前解压目录，下方默认填入建议目录 `%LOCALAPPDATA%\Programs\Geekworm\Mail`。可点“使用当前目录”原地安装，也可以浏览或输入其他绝对路径。“建议目录”可恢复默认值。
3. 选择仅本人可写的本机专用目录，避免公共下载目录、共享目录、磁盘根目录以及含分号或百分号的路径。独立版和轻量版请分开安装。
4. 点击“确认安装”。轻量版先检查 Node.js。安装器按需创建目录，更新程序和安装器，保留目标目录已有的 `config.ini`。原地安装无需复制。目标目录会加入用户 PATH，重复安装不重复添加。取消或关闭确认窗口不会执行安装。

无需管理员权限。便携使用可以跳过安装，在解压目录中运行。图形安装不注册 AI 客户端，也不安装 Skill。Lite 安装前会检查 Node.js，不会自动安装 Node.js。临时解压目录和安装目录不同时，请在安装目录中配置和启动程序。

两个版本都包含 `install.exe`、`INSTALL.md` 和 `config.ini`。独立版另含 `geekworm-mail.exe`，轻量版另含 `geekworm-mail.cjs` 和 `geekworm-mail.cmd`。运行 `geekworm-mail --licenses` 可查看内置第三方许可声明。使用手册和客户端配置示例保留在项目仓库中。

重新打开命令提示符，运行 `where.exe geekworm-mail` 查看命令位置，再运行 `geekworm-mail --status`。若路径不对，检查用户 PATH 中的旧目录，必要时注销后重新登录。

程序按需在当前用户的 `%LOCALAPPDATA%\Geekworm\Mail\tmp` 下临时释放内置凭据组件，使用 Windows DPAPI 保护密码和操作预览。组件通过私有管道传递数据，结束后尝试删除临时程序。请保留系统安全策略。

- `CREDENTIAL_HELPER_FAILED` 表示组件无法运行。检查 .NET Framework、目录权限及应用控制策略，必要时联系管理员。
- `CREDENTIAL_DECRYPT_FAILED` 表示解密失败。核对 Windows 用户和电脑后再考虑重设密码。
- `CREDENTIAL_SAVE_FAILED` 表示凭据未保存。检查 DPAPI 和数据目录写权限。导入失败后及时清空 INI 中残留的明文密码。

## 邮箱配置

1. 打开安装完成提示中的目标目录。便携使用时打开解压目录。
2. 用记事本打开该目录中的 `config.ini`，先核对 [imap] 和 [smtp]（见下方速查表），再在 [mail] 中填写邮箱和**客户端专用密码**。不要加引号。示例中的地址须替换，密码行在随包模板里是空的。

   ```ini
   [mail]
   email =
   password =

   [imap]
   host = imap.exmail.qq.com
   port = 993
   security = ssl

   [smtp]
   host = smtp.exmail.qq.com
   port = 465
   security = ssl
   ```

3. 以 UTF-8 保存并关闭记事本。双击 `geekworm-mail.exe`（轻量版为 `geekworm-mail.cmd`），也可自行运行 `geekworm-mail --check`。程序先用当前 Windows 用户的 DPAPI 加密保存密码，再清空文件里的 password，随后分别验证 IMAP 和 SMTP 登录。检查不会拉取邮件或发送测试信。
4. 确认收件和发件均显示“登录成功”，按 Enter 关闭窗口。重新打开 config.ini，确认 password 已留空。以后无需重新填写。

如果还没有专用密码，请先在企业邮箱的客户端设置中开通 IMAP 和 SMTP 并获取密码，或联系邮箱管理员。请勿把密码发给 AI。

## 常用邮箱服务器速查

先核对两个服务器，再填写密码。以下是配置参考，各服务商的实际权限以邮箱后台为准。程序用完整邮箱地址作为用户名，IMAP 和 SMTP 共用一份密码。

| 邮箱 | IMAP 收件地址 | 端口 / security | SMTP 发件地址 | 端口 / security | 登录提示 |
| --- | --- | --- | --- | --- | --- |
| [腾讯企业邮箱](https://www.qi-qq.com/NewsDetail/7413390.html) | imap.exmail.qq.com | 993 / ssl | smtp.exmail.qq.com | 465 / ssl | 随包模板，使用客户端专用密码 |
| [QQ 邮箱](https://www.niceggie.com/helpcenter/zh/ai-team/email-authorization/) | imap.qq.com | 993 / ssl | smtp.qq.com | 465 / ssl | 开启 IMAP/SMTP，使用授权码 |
| [网易 163](https://consumer.huawei.com/cn/support/content/zh-cn15872099/) | imap.163.com | 993 / ssl | smtp.163.com | 465 / ssl | 客户端授权码 |
| [网易 126](https://help.mail.126.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac286624f309a1a7089) | imap.126.com | 993 / ssl | smtp.126.com | 465 / ssl | 客户端授权码 |
| [阿里邮箱](https://help.aliyun.com/zh/document_detail/36576.html) | imap.qiye.aliyun.com | 993 / ssl | smtp.qiye.aliyun.com | 465 / ssl | 核对所属区域和企业客户端策略 |
| [Gmail](https://developers.google.com/workspace/gmail/imap/imap-smtp) | imap.gmail.com | 993 / ssl | smtp.gmail.com | 587 / starttls 或 465 / ssl | 仅适用于允许应用专用密码的账号 |
| [Outlook.com](https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com) | outlook.office365.com | 993 / ssl | smtp-mail.outlook.com | 587 / starttls | 官方要求 OAuth2，此版本不支持，仅供查阅 |

服务商如提供专属域名或区域节点，请以该邮箱后台说明为准。以上服务未逐一实测。暂不支持 OAuth 2.0、独立登录名或明文登录。

### Gmail 完整示例

先开启 Google 两步验证，确认账号允许生成[应用专用密码](https://support.google.com/mail/answer/185833?hl=zh-Hans)。在 password 等号后填写生成的应用专用密码。不要使用 Google 主密码。若该选项不可用或组织强制 OAuth，本版无法接入。

```ini
[mail]
email = name@gmail.com
password =

[imap]
host = imap.gmail.com
port = 993
security = ssl

[smtp]
host = smtp.gmail.com
port = 587
security = starttls
```

Gmail 若选 SMTP 465，请同时改为 `security = ssl`。

### 加密方式与升级

- `ssl` 表示连接伊始就使用 TLS。这里沿用客户端常见的设置名称，最低协议为 TLS 1.2。
- `starttls` 表示先询问服务器能力，再发出 STARTTLS 命令。TLS 握手与证书验证成功后才提交凭据。服务器拒绝升级或证书无效会中止登录。两种方式都保护客户端到邮件服务器的连接，不提供邮件正文的端到端加密。参见 [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html)。
- 新装和升级都需要完整的 config.ini。每个服务器段必须明确填写 host、port 和 security，端口是 1 到 65535 的整数。若有一段缺失或无效，程序会停止导入。程序不会根据域名猜测服务器。
- 修改服务器、端口或加密方式后，请核对目标并重新填入专用密码，否则可能提示 INI_SERVER_MISMATCH。保存后双击检查，导入成功后保留服务器设置并清空密码行。已启动的 MCP 需重连。
- **升级时只有 [mail] 的文件无法使用。** 请使用包内完整模板，填回邮箱并核对两组服务器设置。相同 Windows 用户、相同账号和连接参数下，若已有加密凭据，保留 password 行并让值为空即可。缺少文件提示 INI_MISSING，缺少服务器段或加密方式提示 INI_SERVERS_REQUIRED。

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

遇到 CLIENT_ENTRY_CONFLICT 请检查原路径，使用旧版所在目录取消注册或在客户端手工移除旧项。遇到 INVALID_*_CONFIG、UNSUPPORTED_*_CONFIG 或 CLIENT_CONFIG_CHANGED 时先检查原文件，避免并发编辑。EXE_BUSY 表示需先退出正在使用程序的客户端。卸载中断时可能已有部分变更，请重新核对状态和预览。

### 手动接入

运行 `geekworm-mail --mcp-config` 生成含绝对路径且无密码的 JSON。每个客户端配置一次，共用同一份程序。将 `--mcp-config` 输出中的 `geekworm_mail` 项合并到 WorkBuddy 的 `mcpServers` 中，保留其他服务。Codex 使用 TOML，将输出的命令与参数分别填入仓库中的示例。更换目录或 Node.js 路径后重新生成。

在客户端添加本地 MCP 服务，名称填 `geekworm_mail`，传输方式选 STDIO，独立版命令填 EXE 完整路径，参数只填 `mcp`。轻量版命令填 `node` 或 node.exe 的绝对路径，第一个参数是 geekworm-mail.cjs 的绝对路径，第二个参数是 `mcp`。在不同目录解压时，记得调整示例路径。

- [Codex 配置示例](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/codex.example.toml)
- [WorkBuddy 配置示例](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/workbuddy.example.json)

合并配置时保留已有服务。重连后应出现九个邮件工具。先试“查看邮件同步状态”，再试“拉一下收件箱的新邮件”。请保留发送确认，日常用法见[使用手册](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/USAGE.md)。

## 更新密码和排查问题

遇到错误时，先按提示处理。需要协助时请提供操作步骤和错误代码，无需提供邮箱密码、凭据文件或完整配置。

| 错误代码 | 如何处理 |
| --- | --- |
| `EXE_BUSY` | 卸载被阻止。等邮件任务结束，完全退出正在使用该程序的客户端，包括托盘中的程序。用任务管理器查看 geekworm-mail.exe 是否已退出，再重新预览卸载。无需删除配置或强制结束所有进程。 |
| `CLIENT_ENTRY_CONFLICT` | 运行 `geekworm-mail --status` 查看配置文件位置，核对客户端里已有的 geekworm_mail 启动路径。只在确认旧配置不再需要后移除它。 |
| `INVALID_CODEX_CONFIG` / `INVALID_WORKBUDDY_CONFIG` | 先备份客户端配置文件，检查 config.toml 或 mcp.json 格式和重复项。不要直接覆盖其他 MCP 配置。 |
| `INCOMPATIBLE_DATABASE` | 保留数据目录，改用与该数据库匹配的程序版本。重新填写密码无法解决此问题。 |

- **换密码**　重新填写同一邮箱和新专用密码，保存、关闭编辑器、双击。密码在登录验证前更新，即使输入错误也会覆盖原凭据。更正后重复此步骤。已导入的账号无需为升级重填密码。
- **没有账号或缺少凭据**　核对文件名是否误存成 config.ini.txt。INI 以 [mail] 开头，[imap] 和 [smtp] 各写一次。首次导入需要同时填写两项。空密码不会删除已存凭据。
- **登录失败**　核对邮箱、专用密码和相应协议权限。连接超时或证书异常时检查网络和系统时间。登录成功只证明服务器接受了身份验证。
- **导入失败**　检查文件夹写权限、文件是否被占用。未导入时可能留有明文，请立即检查并清空密码行。编辑器备份、磁盘历史或同步服务可能保留旧内容。不要共享填过密码的文件夹。需要避免明文落盘时，可使用[使用手册](https://github.com/geekworm-com/geekworm-mail/blob/main/packaging/USAGE.md)中的隐藏输入方式。
- **多账号**　有新密码时导入的邮箱成为默认账号，其他启用账号仍保留。仅编辑邮箱地址不会切换默认账号。自定义服务器可在 INI 中设置。多个程序目录仍共享当前 Windows 用户的数据。
- **启动方式**　双击、CLI 邮件命令、`--accounts` 和 MCP 启动都会检查同目录 INI 并导入非空密码。只有双击或 `--check` 主动测试登录。已运行的 MCP 不轮询文件。

## 升级与回退

让正在执行的任务完成，断开该 EXE 的 MCP 连接，备份旧程序和配置。将新版解压到单独目录，运行安装器并选择原安装目录，按上面的升级说明核对完整 config.ini。双击复查后重连客户端。需要回退时在数据库结构兼容的前提下恢复旧 EXE。遇到 INCOMPATIBLE_DATABASE 请停用并联系维护人员。

数据和加密凭据位于 `%LOCALAPPDATA%\Geekworm\Mail`，请勿删除或随包转发。升级后重新预览尚未提交的邮件。对发送结果未知的邮件先核实，不要重复发送。

## 取消注册和卸载

仅断开一个客户端时用 `geekworm-mail --unregister codex` 或 `geekworm-mail --unregister workbuddy`。不会删除程序或影响另一个客户端。

1. 退出所有使用该程序的客户端，在安装目录打开 CMD，运行 `geekworm-mail --status` 核对程序位置。
2. 运行 `geekworm-mail --uninstall` 核对预览。检查 `unregister`、`removePath` 和 `removeFiles`，尤其注意同目录是否还有其他工具。
3. 确认后运行 `geekworm-mail --uninstall --confirmed`。仅移除匹配的用户级注册项、本目录的用户 PATH 条目和列出的程序文件。保留 config.ini、个人数据、Skill、说明文件和其他客户端的配置。不会删除服务器邮件或整个目录。
4. 轻量版返回 `removed`。独立版返回 `removal_scheduled`，由临时组件在进程退出后核对摘要并删除 EXE。几秒后查看 `verify` 指向的文件是否消失。若仍存在，关闭占用进程，重新预览。临时组件可能保留在个人数据的 tmp 目录中。重新打开 CMD 后检查 PATH。
