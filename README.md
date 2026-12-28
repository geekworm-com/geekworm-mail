# Geekworm Mail

**简体中文** · [English](README.en.md) · [下载 Windows 版本](https://github.com/geekworm-com/geekworm-mail/releases)

Geekworm Mail 是一款运行在 Windows 上的本地邮件工具。你可以在**支持本地 MCP（stdio）的 AI 客户端**里用自然语言处理邮件，也可以直接使用命令行。

- **查收与搜索**　按需拉取新邮件，在本地搜索已同步的主题和正文，按邮件引用关系查看往来记录。
- **回复与整理**　下载附件和内嵌图片，预览回复、保存服务器草稿、发送邮件，或将邮件移到指定文件夹。
- **一次安装，多端共用**　同一 Windows 用户下的多个客户端共用邮箱配置、邮件缓存和附件。打开客户端不会自动收取邮件。

## 快速开始

### 1. 下载并解压

在 [Releases](https://github.com/geekworm-com/geekworm-mail/releases) 的 Assets 中选择一个 ZIP。**不确定选哪个时，下载独立版。**

| 版本 | 运行环境 | 双击检查邮箱 |
| --- | --- | --- |
| 独立版 `standalone` | 内置 Node.js | `geekworm-mail.exe` |
| 轻量版 `lite` | 需已安装 Windows x64 Node.js 24 或更高版本 | `geekworm-mail.cmd` |

两版功能相同，均需 Windows x64 和 .NET Framework 4.x，无需 PowerShell 或 npm。

### 2. 选择安装方式

将 ZIP 解压到单独目录。0.7.0 起，两个版本都包含 [INSTALL.md](packaging/INSTALL.md)。安装和注册无需提供邮箱密码。

**让 AI 安装**　把解压后 `INSTALL.md` 的本机路径发给 Codex 或 WorkBuddy，例如：

> 请按 D:\Downloads\Geekworm-Mail\INSTALL.md 安装并注册到 Codex。保留已有邮箱配置，不读取密码，不收发邮件。

也可以在解压目录的 CMD 中运行 `start "" /wait ".\install.exe" --silent --register codex`。将 `codex` 换成 `workbuddy` 即可注册另一个客户端。详见 [AI 安装步骤和退出码](packaging/INSTALL.md#让-ai-安装)。

**手动安装**　双击 `install.exe`，选择目录并确认，再按[客户端接入指南](packaging/INSTALL.md#接入-codex-或-workbuddy)注册。其他支持本地 stdio 的客户端可用 `geekworm-mail --mcp-config` 获取启动配置。

### 3. 配置邮箱并开始使用

请自己在安装目录填写 [config.ini](packaging/config.ini)，双击启动文件检查登录。支持 IMAP 和 SMTP 密码认证、直接 TLS 和 STARTTLS，暂不支持 OAuth 2.0。参见[邮箱配置](packaging/INSTALL.md#邮箱配置)和[常用服务器地址及 Gmail 示例](packaging/INSTALL.md#常用邮箱服务器速查)。

重启已注册的客户端，检查是否能看到 9 个邮件工具。

连接后，可以试试这几种问法。

> 拉一下收件箱的新邮件，按时间倒序列出。
>
> 查找同时提到 X1017 和 CRC 的邮件，看看之前是怎么回复的。
>
> 给第 2 封邮件拟一份英文回复，附上中文对照，先不要发送。

## 直接使用命令行

无需 AI 客户端。以下命令依次查看帮助、查询同步状态、拉取新邮件和搜索本地缓存。

```cmd
geekworm-mail --help
geekworm-mail sync status
geekworm-mail search --latest
geekworm-mail search X1017 CRC --match all
```

## 工具一览

| MCP 工具 | CLI | 功能 |
| --- | --- | --- |
| `mail_search` | `search` | 搜索缓存，追加 `--latest` 拉取新邮件 |
| `mail_get` | `get` | 阅读正文、引用和邮件头 |
| `mail_thread` | `thread` | 按引用关系查看当前账号可见的往来 |
| `mail_media` | `media` | 下载附件、内嵌图片或原始 EML |
| `mail_send` | `send` | 预览、保存服务器草稿、授权发送、回复和回复全部 |
| `mail_sync` | `sync` | 查询进度、增量同步、历史补录 |
| `mail_move` | `move` | 移动或恢复指定副本 |
| `mail_delete` | `delete` | 移至回收站，禁止永久删除 |
| `mail_folder` | `folder` | 列出、创建、重命名文件夹 |

## 数据与操作安全

- 本地数据保存在 `%LOCALAPPDATA%\Geekworm\Mail`。AI 客户端可能收到你请求的邮件正文和附件，请遵守公司数据处理要求。
- 发送、保存草稿、移动邮件及修改文件夹前，先核对预览再确认。删除只移至回收站。SMTP 接受邮件不代表最终送达，结果未知时请先核实，避免重复发送。
- 升级前请断开 MCP，备份旧程序并保留完整的 `config.ini`。详见[升级与回退](packaging/INSTALL.md#升级与回退)和[取消注册与卸载](packaging/INSTALL.md#取消注册和卸载)。

## 从源码构建

开发和打包使用 Windows x64、.NET Framework 4.x 自带的 C# 编译器、Node.js、PowerShell 7 和 Git for Windows 自带的 OpenSSL。请在干净的项目目录执行，勿在 `build/` 或 `dist/` 中放置个人配置。

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

## 可选的 Geekworm Mail Skill

将 [skill/](skill/) 下的全部内容复制到 `%USERPROFILE%\.codex\skills\geekworm-mail`。将 references 下的 profile.example.md 和 signature.example.html 复制到安装后的技能根目录，分别命名为 `profile.md` 和 `signature.html`，替换示例地址、抄送规则和完整落款。升级时保留个人配置和签名。不要填写邮箱密码。

重新打开 Codex，在新对话里输入“$geekworm-mail 拉一下新邮件”。签名由 AI 在预览前合并，单独使用 CLI 或 MCP 时不会自动追加。

## 项目资料

- [安装与升级](packaging/INSTALL.md) · [使用手册](packaging/USAGE.md)
- [需求规格](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [技术设计与开发计划](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [附件验收标准](docs/ACCEPTANCE.md#附件五个场景) · [验收记录](docs/ACCEPTANCE.md)
- [源码](src/) · [测试](tests/) · [打包脚本](packaging/)
