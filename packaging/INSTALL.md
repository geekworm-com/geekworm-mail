# Geekworm Mail 快速安装

适用 Windows x64。两个版本均可直接解压，无需运行 npm install。程序使用系统自带的 Windows PowerShell 保护凭据。

| 版本 | 运行环境 | 启动文件 |
| --- | --- | --- |
| standalone 独立版 | 内置 Node.js，不需要另装 | geekworm-mail.exe |
| lite 轻量版 | 需能执行 node.exe，已测试 Node.js x64 24.14.1 | geekworm-mail.cmd |

下文提到的 EXE 和双击操作，轻量版使用同目录 CMD。升级轻量版时同时替换 CJS 和 CMD。

## 第一次使用

1. 向发布人核对 ZIP 来源与 SHA-256。将压缩包解压到本人可写、不会共享或同步的固定目录，例如 `D:\Geekworm-Mail`。不要在压缩包里直接运行。
2. 用记事本打开 EXE 旁边的 `config.ini`，先核对 [imap] 和 [smtp]（见下方速查表），再在 [mail] 中填写邮箱和**客户端专用密码**。不要加引号。示例中的地址须替换，密码行在随包模板里是空的。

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

3. 以 UTF-8 保存并关闭记事本。双击 `geekworm-mail.exe`。程序先用当前 Windows 用户的 DPAPI 加密保存密码，再清空文件里的 password，随后分别验证 IMAP 和 SMTP 登录。检查不会拉取邮件或发送测试信。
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

在客户端添加本地 MCP 服务，名称填 `geekworm_mail`，传输方式选 STDIO，独立版命令填 EXE 完整路径，参数只填 `mcp`。轻量版命令填 `node` 或 node.exe 的绝对路径，第一个参数是 geekworm-mail.cjs 的绝对路径，第二个参数是 `mcp`。在不同目录解压时，记得调整示例路径。

- [Codex 配置示例](codex.example.toml)
- [WorkBuddy 配置示例](workbuddy.example.json)

合并配置时保留已有服务。重连后应出现六个邮件工具。先试“查看邮件同步状态”，再试“拉一下收件箱的新邮件”。请保留发送确认，日常用法见[使用手册](USAGE.md)。

## 更新密码和排查问题

- **换密码**　重新填写同一邮箱和新专用密码，保存、关闭编辑器、双击。密码在登录验证前更新，即使输入错误也会覆盖原凭据。更正后重复此步骤。已导入的账号无需为升级重填密码。
- **没有账号或缺少凭据**　核对文件名是否误存成 config.ini.txt。INI 以 [mail] 开头，[imap] 和 [smtp] 各写一次。首次导入需要同时填写两项。空密码不会删除已存凭据。
- **登录失败**　核对邮箱、专用密码和相应协议权限。连接超时或证书异常时检查网络和系统时间。登录成功只证明服务器接受了身份验证。
- **导入失败**　检查文件夹写权限、文件是否被占用。未导入时可能留有明文，请立即检查并清空密码行。编辑器备份、磁盘历史或同步服务可能保留旧内容。不要共享填过密码的文件夹。需要避免明文落盘时，可使用[使用手册](USAGE.md)中的隐藏输入方式。
- **多账号**　有新密码时导入的邮箱成为默认账号，其他启用账号仍保留。仅编辑邮箱地址不会切换默认账号。自定义服务器可在 INI 中设置。多个程序目录仍共享当前 Windows 用户的数据。
- **启动方式**　双击、CLI 邮件命令、`--accounts` 和 MCP 启动都会检查同目录 INI 并导入非空密码。只有双击或 `--check` 主动测试登录。已运行的 MCP 不轮询文件。

## 升级与回退

让正在执行的任务完成，断开该 EXE 的 MCP 连接，备份旧 EXE。核对新版来源后，替换同路径的程序文件，按上面的升级说明核对完整 config.ini。双击复查后重连客户端。需要回退时在数据库结构兼容的前提下恢复旧 EXE。遇到 INCOMPATIBLE_DATABASE 请停用并联系维护人员。

数据和加密凭据位于 `%LOCALAPPDATA%\Geekworm\Mail`，请勿删除或随包转发。升级后重新预览尚未提交的邮件。对发送结果未知的邮件先核实，不要重复发送。
