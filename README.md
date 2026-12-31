# Geekworm Mail

**简体中文** · [English](README.en.md) · [最新版本](https://github.com/geekworm-com/geekworm-mail/releases/latest) · [Windows 安装](packaging/INSTALL.md) · [macOS 安装](packaging/macos/INSTALL.md)

**Geekworm Mail 是 Windows 和 macOS 上的本地邮件 MCP Server 和命令行工具（CLI）。** 在 Codex、WorkBuddy 或其他支持本地 MCP（stdio）的客户端里用自然语言处理邮件，也能直接运行命令，用脚本读取 JSON 结果。两种方式共用同一套邮箱配置和缓存。

## 下载 0.13.0

**[Windows x64 ZIP](https://github.com/geekworm-com/geekworm-mail/releases/download/v0.13.0/Geekworm-Mail-0.13.0-win-x64.zip)** · **[macOS ZIP](https://github.com/geekworm-com/geekworm-mail/releases/download/v0.13.0/Geekworm-Mail-0.13.0-macos.zip)**

**升级到 0.13.0**　新增四个本地只读工具，保留原有 13 个工具和 CLI 命令。升级后重连 MCP，确认可见 17 个工具。

**0.12.0 升级**　保存草稿改用 `mail_draft`，旧 send 草稿模式已移除。转发支持按已授权任务自动提交。用 `--data-dir` 选择独立目录。查看[账号管理与私有输入接口](docs/ACCOUNT-API.md)及[使用手册](packaging/USAGE.md)。

请先阅读对应压缩包内的 `INSTALL.md`。两个平台均需本机 Node.js 22.23.4+（含 SQLite 和 FTS5）。

**macOS** 支持 CLI 与本地 MCP。Intel Mac 和 Finder 冷启动尚未验证。

**Windows x64** 还需要 .NET Framework 4.x 和 x64 版 Node.js。安装器先查找系统 Node.js，再检查 WorkBuddy 自带的版本。通过 SQLite 和 FTS5 检测即可使用，无需另装依赖。若未通过，请从 [Node.js 官网](https://nodejs.org/en/download) 安装 Windows x64 LTS，保留 Add to PATH，再点击“重新检测”。

## 核心特性

- **按需同步与全文搜索**　用 IMAP 增量收取邮件，用 SQLite FTS5 在本地搜索已同步的主题和正文。启动客户端不会自动收信，默认保留未读状态。
- **会话追踪与副本识别**　按邮件引用串联当前账号可见的往来，提示缺失或有歧义的引用。原始 Message-ID 缺失或无效时，用 SHA-256 内容指纹识别可能相同的副本，指纹不用于推断回复关系。
- **附件与回复**　下载附件、内嵌图片和原始 EML，直接附加本地文件。可保存服务器草稿，或预览并确认后通过 SMTP 发信。
- **多账号共用一套安装**　同一系统用户可在多个客户端间共用账号和缓存。无需单独部署数据库或后台服务。
- **收信编码兼容（0.10.4）**　新解析的 UTF-8 正文可识别部分 Foxmail 邮件中的 CESU-8 代理对，保留 🌐 等字符。已缓存的乱码不会自动修复。
- **回复引用（0.10.0）**　回复、回复全部和回复草稿会在签名后引用所选来信，保留其中已有的历史内容。按需嵌入引用中的 CID 图片，不重发普通附件。用 `quote: false` 或 `send --json draft.json --no-quote` 可关闭正文引用，仍保留会话关联。
- **双格式邮件**　HTML 和 Markdown 自动生成同一封邮件的 HTML 与纯文本版本，签名只需维护一份 HTML。纯文本邮件保持纯文本。
- **正文预览（0.10.0）**　清单和会话的 `preview` 替代 `summary`，显示正文前 240 个字符。搜索仍覆盖全文。AI 客户端按需生成摘要，数据库只保存原文预览。
- **发件人优先级**　搜索、阅读和会话结果提供 `priority`。可选 Skill 优先展示高优先级来信，未标注与普通优先级同组。详见[使用手册](packaging/USAGE.md#搜索阅读和会话)。

## macOS 快速开始

解压后，在该目录的终端运行下列命令。只使用 CLI 时去掉 `--register codex`。安装程序不修改 PATH。

```sh
./install.command --register codex
~/.local/bin/geekworm-mail --init
```

在 `~/Library/Application Support/Geekworm Mail/config.json` 填写邮箱与服务器参数，密码字段留空。将下面的示例邮箱换成自己的邮箱，在终端隐藏输入客户端密码。

```sh
~/.local/bin/geekworm-mail --credential user@example.com set
~/.local/bin/geekworm-mail --check
~/.local/bin/geekworm-mail --status
```

**macOS 凭据采用可逆 Base64 编码，能读取文件的人可以还原密码。** 请保护用户目录和备份。注册后重新打开 Codex。升级、回退和卸载见 [macOS 安装说明](packaging/macos/INSTALL.md)。

## Windows 快速开始

### 1. 选择安装方式

发布包随附 [INSTALL.md](packaging/INSTALL.md)。安装和注册无需提供邮箱密码。

**让 AI 安装**　把解压后 `INSTALL.md` 的本机路径发给 Codex 或 WorkBuddy，例如：

> 请按 D:\Downloads\Geekworm-Mail\INSTALL.md 安装并注册到 Codex。保留已有邮箱配置，不读取密码，不收发邮件。

也可以在解压目录的 CMD 中运行 `start "" /wait ".\install.exe" --silent --register codex`。将 `codex` 换成 `workbuddy` 即可注册另一个客户端。详见 [AI 安装步骤和退出码](packaging/INSTALL.md#让-ai-安装)。

**手动安装**　双击 `install.exe`，将鼠标停在 Node.js 一行可查看路径。选择安装目录，按需勾选 Codex、WorkBuddy 或两者。已有注册保持不变。确认后默认打开邮箱设置。其他本地 stdio 客户端可用 `geekworm-mail --mcp-config` 获取[启动配置](packaging/INSTALL.md#接入-codex-或-workbuddy)。

### 2. 用图形界面配置邮箱

1. **打开设置**　从开始菜单选择 **Geekworm Mail → 邮箱设置**。也可以双击安装目录中的 `geekworm-mail.cmd`，或在新开的命令提示符中运行 `geekworm-mail --settings`。
2. **添加邮箱**　首次打开时列表可能为空。点击 **添加邮箱**，选择邮箱服务商，例如腾讯企业邮箱、Gmail 或 QQ 邮箱。列表中没有你的服务商时，选择 **自定义**。
3. **填写登录信息**　输入完整邮箱地址。在 **客户端密码** 中填写邮箱服务商提供的授权码或应用专用密码。请直接在窗口中输入，不要发给 AI。
4. **核对服务器**　分别核对 **IMAP 收件** 和 **SMTP 发件** 的服务器地址、端口和加密方式。选择自定义时，按服务商提供的参数填写这两行。
5. **测试并保存**　点击 **测试连接**，分别查看 IMAP 和 SMTP 的登录结果。如果其中一项失败，检查对应的服务器参数和客户端密码。两项都成功后点击 **保存**。测试不会收发邮件，也不会自动保存。保存时由 Windows 加密保管密码。
6. **管理多个邮箱**　重复上述步骤添加其他账号。选中常用邮箱，点击 **设为默认**，确认“默认”列显示“是”。未指定账号时，Geekworm Mail 会使用默认邮箱。

在主窗口选中已保存的邮箱，点击 **检查连接** 可再次验证登录。点击 **编辑** 可更新设置。邮箱地址及服务器参数不变时，密码留空即可沿用已保存的密码。点击 **打开配置目录** 可找到 `config.json`。

重启已注册的 AI 客户端。0.12.1 可发现 13 个邮件工具，0.13.0 可发现 17 个。

### 3. 多邮箱与命令行

每个邮箱可使用不同的 IMAP、SMTP 服务器、端口和加密方式。可在 AI 请求中明确指定邮箱。支持密码认证、直接 TLS 和强制 STARTTLS，暂不支持 OAuth 2.0。

安装器和首次打开设置时均会补建程序旁缺失的 `config.json`。便携用户可执行 `geekworm-mail --init` 生成腾讯企业邮箱和 Gmail 两个空示例。已有文件不会被覆盖。详见[邮箱配置](packaging/INSTALL.md#邮箱配置)、[常用服务器](packaging/INSTALL.md#常用邮箱服务器速查)和[高级选项](packaging/USAGE.md#多账号和高级配置)。

## 使用示例

> 拉一下收件箱的新邮件，按时间倒序列出。
>
> 查找同时提到 X1017 和 CRC 的邮件，看看之前是怎么回复的。
>
> 给第 2 封邮件拟一份英文回复，附上中文对照，先不要发送。

## 直接使用命令行

无需 AI 客户端。以下命令依次查看帮助、查询同步状态、拉取新邮件和搜索本地缓存。

```cmd
geekworm-mail --help --json
geekworm-mail --accounts
geekworm-mail --check --account a@example.invalid
geekworm-mail sync status
geekworm-mail search --latest
geekworm-mail search X1017 CRC --match all
geekworm-mail search CRC --account a@example.invalid
```

## 工具一览

| MCP 工具 | CLI | 功能 |
| --- | --- | --- |
| `mail_search` | `search` | 搜索缓存，追加 `--latest` 拉取新邮件 |
| `mail_get` | `get` | 阅读正文、引用和邮件头 |
| `mail_thread` | `thread` | 按引用关系查看当前账号可见的往来 |
| `mail_media` | `media` | 下载附件、内嵌图片或原始 EML |
| `mail_send` | `send` | 新邮件、回复、回复全部、转发及发送已有草稿 |
| `mail_accounts` | `account list/status` | 只读账号与凭据状态 |
| `mail_flags` | `flags` | 已读、未读、星标及标准 IMAP 标签 |
| `mail_stats` | `stats` | 按时段和分组统计，默认查本地 |
| `mail_draft` | `draft` | 查询、读取、新建、更新及移除服务器草稿 |
| `mail_sync` | `sync` | 查询进度、增量同步、历史补录 |
| `mail_move` | `move` | 移动或恢复指定副本 |
| `mail_delete` | `delete` | 移至回收站，禁止永久删除 |
| `mail_folder` | `folder` | 列出、创建、重命名文件夹 |

### 0.13.0 新增的本地只读工具

以下四个入口复用现有 CLI 能力。它们只查询缓存，无法确认服务器上是否有新邮件。需要刷新时仍使用 `mail_search` 并指定 `latest=true`。

| MCP 工具 | 对应 CLI | 功能 |
| --- | --- | --- |
| `mail_search_local` | `search` | 搜索、筛选和分页 |
| `mail_stats_local` | `stats` | 按日期和分组统计 |
| `mail_sync_status` | `sync status` | 查看同步进度和覆盖缺口 |
| `mail_flags_get` | `flags get`、`flags listLabels` | 读取标记或列举标签 |

升级后重连 MCP。旧会话若仍显示 13 个工具，请刷新工具列表。用 `geekworm-mail capabilities` 核对 apiVersion 1 和 toolSchemaVersion 2。审批策略由客户端决定。详见[工具发现说明](docs/MCP-DISCOVERY.md)。

## 数据与操作安全

- 每个邮箱的客户端密码由 Windows DPAPI 按当前用户加密，分别保存在 `%LOCALAPPDATA%\Geekworm\Mail\credentials\` 下的 `.dpapi` 文件中。GUI 不写入明文密码。手填的 password 会在导入成功后清空。
- Windows 本地数据保存在 `%LOCALAPPDATA%\Geekworm\Mail`。AI 客户端可能收到你请求的邮件正文和附件，请遵守公司数据处理要求。
- 发送、保存草稿、移动邮件及修改文件夹前，先核对预览再确认。删除只移至回收站。SMTP 接受邮件不代表最终送达，结果未知时请先核实，避免重复发送。
- 请妥善保管 `config.json`。Windows 用户如需移除程序，参阅[取消注册与卸载](packaging/INSTALL.md#取消注册和卸载)。

## 从源码构建

两个平台的正式 ZIP 统一输出到 `dist/`，中间文件和摘要保留在 `build/`。同版本的正式包不会被覆盖。

macOS 使用 Node.js 和 OpenSSL。执行 `npm ci` 后，运行 `npm test` 做回归测试，或运行 `npm run package:macos` 完成构建、回归测试和正式打包。

Windows x64 开发和打包使用 .NET Framework 4.x 自带的 C# 编译器、Node.js、PowerShell 7 和 Git for Windows 自带的 OpenSSL。请在干净的项目目录执行，勿在 `build/` 或 `dist/` 中放置个人配置。

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

## 可选的 Geekworm Mail Skill

macOS 请将 [skill/](skill/) 下的全部内容复制到 `~/.codex/skills/geekworm-mail`，Windows 则复制到 `%USERPROFILE%\.codex\skills\geekworm-mail`。将 references 下的 profile.example.md 和 signature.example.html 复制到安装后的技能根目录，分别命名为 `profile.md` 和 `signature.html`，替换示例地址、抄送规则和完整落款。不要填写邮箱密码。

重新打开 Codex，在新对话里输入“$geekworm-mail 拉一下新邮件”。签名由 AI 在预览前合并，单独使用 CLI 或 MCP 时不会自动追加。

## 项目资料

- [Windows 安装](packaging/INSTALL.md) · [macOS 安装](packaging/macos/INSTALL.md) · [使用手册](packaging/USAGE.md)
- [需求规格](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [技术设计与开发计划](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [附件验收标准](docs/ACCEPTANCE.md#附件五个场景) · [验收记录](docs/ACCEPTANCE.md)
- [源码](src/) · [测试](tests/) · [打包脚本](packaging/)

## 许可证

本项目采用 [MIT 许可证](LICENSE)。运行 `geekworm-mail --licenses` 查看第三方许可声明。
