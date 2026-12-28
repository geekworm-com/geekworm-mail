# Geekworm Mail

**简体中文** · [English](README.en.md) · [下载 Windows 版本](https://github.com/geekworm-com/geekworm-mail/releases)

Geekworm Mail 让你从命令行、Codex 或 WorkBuddy 处理支持 IMAP 和 SMTP 密码认证的邮箱。随包配置使用腾讯企业邮箱。两个入口共用本机的账号、邮件缓存和附件。通过 IMAP 按需收取邮件，通过 SMTP 发送。MCP 使用标准输入输出，无需后台服务或监听端口。

## 选择下载包

从 `0.1.0` 起，独立版和轻量版共用三段式版本号。小改动或修复递增第三位（`0.1.1`），新增功能递增第二位（`0.2.0`），重大版本升级递增第一位（`1.0.0`）。

在 [Releases](https://github.com/geekworm-com/geekworm-mail/releases) 的 Assets 中选一个 Windows x64 ZIP。GitHub 自动生成的 Source code 需要自行构建。

| 压缩包名称包含 | 适合谁 | 双击启动 |
| --- | --- | --- |
| **standalone** | 普通员工，内置 Node.js 26.15.1 | `geekworm-mail.exe` |
| **lite** | 已安装 Windows x64 Node.js 的用户，已用 24.14.1 测试 | `geekworm-mail.cmd` |

两版功能相同，均无需安装 npm 依赖。轻量版请先运行 `node -v`，确认终端及 AI 客户端都能找到 Node.js。两版都使用系统自带的 Windows PowerShell 保护凭据。

## 首次使用

1. 核对 ZIP 的 SHA-256，解压到本人可写、不会共享或同步的目录，例如 `D:\Geekworm-Mail`。
2. 用记事本编辑同目录的 `config.ini`，先核对两段服务器设置，再填写邮箱和客户端专用密码。保存并关闭编辑器。
3. 双击上表的启动文件，确认 IMAP 和 SMTP 都能登录。检查不会同步邮件或发送测试信。
4. 重新打开配置文件，确认密码行已清空。若导入失败，请立即检查并移除残留明文。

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

程序在验证登录前将密码用 Windows DPAPI 加密保存，并清空 INI 密码行。编辑器备份或同步历史可能保留明文。需要避免明文落盘时，可按[使用手册](packaging/USAGE.md)使用隐藏输入。不要把密码交给 AI。

## 邮箱服务器

[config.ini 模板](packaging/config.ini) 分别在 `[imap]` 和 `[smtp]` 中提供 host、port、security。服务器地址和端口来自配置文件。**首次使用和升级都要求完整的 config.ini**，包含 [mail]、[imap]、[smtp]。缺少文件、段或字段会停止操作，不回退到旧设置。若原文件只有 [mail]，请使用新版模板，填回邮箱并核对两组服务器参数。相同 Windows 用户且连接参数未变时，可沿用已加密的密码。

`ssl` 从连接开始就启用 TLS。`starttls` 先协商升级，成功建立 TLS 后才登录。修改地址、端口或加密方式须重新填写凭据。Gmail 可使用 imap.gmail.com 的 993/ssl 和 smtp.gmail.com 的 587/starttls，前提是账号允许应用专用密码。暂不支持 OAuth 2.0。详见[常用邮箱服务器速查及 Gmail 示例](packaging/INSTALL.md#常用邮箱服务器速查)。

## 接入 AI 客户端

添加本地 STDIO 服务 `geekworm_mail`。示例路径请换成实际安装路径。每个 ZIP 都带有对应的 Codex 和 WorkBuddy 配置示例。

| 版本 | 命令 | 参数，按顺序分别填写 |
| --- | --- | --- |
| 独立版 | `D:\Geekworm-Mail\geekworm-mail.exe` | `mcp` |
| 轻量版 | `node` 或 node.exe 绝对路径 | `D:\Geekworm-Mail\geekworm-mail.cjs`、`mcp` |

重连后可以先说“查看同步状态”，再说“拉一下收件箱的新邮件”。启动客户端不会触发收件。邮件内容和附件可能传给你使用的 AI 客户端，请遵守公司数据处理要求。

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

先用 `folder list` 查看路径。移动和恢复要求服务器支持 IMAP MOVE。写入前核对预览，确认后执行一次。可用 `send --draft <previewId> --confirmed` 保存服务器草稿，详见[使用示例](packaging/USAGE.md)。

## 命令行示例

在解压目录打开 PowerShell，选择其中一行设置程序路径。

```powershell
$mail = '.\geekworm-mail.exe'  # 独立版
# $mail = '.\geekworm-mail.cmd'  # 轻量版
& $mail --check
& $mail sync status
& $mail search --latest --folder INBOX
& $mail search X1017 CRC --match all
```

发送前请核对账号、收件人、抄送、正文、签名和附件。保留人工确认。SMTP 接受只表示服务器已接收提交，最终送达和已发送副本需分别核实。结果未知时不要重复提交。

## 存储和升级

两版共享当前 Windows 用户的 `%LOCALAPPDATA%\Geekworm\Mail`。邮件正文、附件缓存和投递记录包含敏感信息。不要上传数据目录或填写过的配置文件。升级前等待发送完成并断开 MCP，备份旧程序，核对配置文件是否完整。切换版本时更新 MCP 命令和参数。

## 从源码构建

开发环境已验证 Windows x64、Node.js 24.14.1、Windows PowerShell、PowerShell 7 和 Git for Windows 自带的 OpenSSL。请在干净的项目目录执行，勿在 `build/` 或 `dist/` 中放置个人配置。

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

`npm run build` 执行类型检查，用 esbuild 生成轻量版 CJS，再通过 Node.js 单文件应用机制生成独立 EXE。`npm test` 包含构建及隔离回归，两版均使用本机模拟邮件服务器。打包脚本读取已构建的程序并校验版本和摘要，自动创建 `dist/`，拒绝覆盖同版本压缩包。

| 目录 | 内容 | 用途 |
| --- | --- | --- |
| `build/` | EXE、CJS、各自的 SHA-256、构建及测试中间文件 | 开发、测试和打包。当前程序可通过 `npm run build` 重建 |
| `dist/` | standalone 和 lite 两个 ZIP 及各自的 .sha256 | 部署时选择一份 ZIP，核对摘要后解压到固定目录 |

员工无需复制 `build/`。升级回退专项测试 `node tests/release.mjs` 默认读取 `build/geekworm-mail-p5.exe`。该历史基线无法用当前源码重建，清理前请单独保留，也可以通过命令行参数指定原版路径。

## 可选的 Geekworm Mail Skill

将 [skills/geekworm-mail](skills/geekworm-mail/SKILL.md) 整个目录复制到 `%USERPROFILE%\.codex\skills\geekworm-mail`。将 references 下的 profile.example.md 和 signature.example.html 复制到安装后的技能根目录，分别命名为 `profile.md` 和 `signature.html`，替换示例地址、抄送规则和完整落款。升级时保留个人配置和签名。不要填写邮箱密码。

重新打开 Codex，在新对话里输入“$geekworm-mail 拉一下新邮件”。签名由 AI 在预览前合并，单独使用 CLI 或 MCP 时不会自动追加。

## 项目资料

- [安装与升级](packaging/INSTALL.md) · [使用手册](packaging/USAGE.md)
- [需求规格](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [技术设计与开发计划](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [附件验收标准](docs/ACCEPTANCE.md#附件五个场景) · [验收记录](docs/ACCEPTANCE.md)
- [源码](src/) · [测试](tests/) · [打包脚本](packaging/)
