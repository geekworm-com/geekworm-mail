# Geekworm Mail

[简体中文](README.md) · **English** · [Windows downloads](https://github.com/geekworm-com/geekworm-mail/releases)

Geekworm Mail is a local email tool for Windows. Use natural language in an **AI client that supports local MCP servers over stdio**, or work directly from the command line.

- **Find mail.** Fetch new messages on demand, search cached subjects and bodies, and follow conversations using message references.
- **Reply and organize.** Download attachments and inline images, preview replies, save drafts to the server, send mail, and move messages between folders.
- **Share one installation.** Clients running under the same Windows user share accounts, cached mail, and attachments. Opening a client does not trigger a sync.

## Quick start

### 1. Download and extract

Choose one ZIP under Assets on the [Releases page](https://github.com/geekworm-com/geekworm-mail/releases). **If unsure, choose Standalone.**

| Edition | Runtime | Double-click to check your account |
| --- | --- | --- |
| `standalone` | Bundled Node.js | `geekworm-mail.exe` |
| `lite` | Requires Windows x64 Node.js 24 or later | `geekworm-mail.cmd` |

Both editions offer the same features and require Windows x64 and .NET Framework 4.x. Neither requires PowerShell or npm.

1. Extract the entire ZIP into a separate folder. For upgrades, close connected clients first and avoid extracting over your existing configuration.
2. Double-click `install.exe`. Keep the suggested location (`%LOCALAPPDATA%\Programs\Geekworm\Mail`), select “使用当前目录” to use the extracted folder, or browse for or type another local path.
3. Select “确认安装” to copy the program and add the destination to your user PATH. Setup preserves any existing `config.ini` there. Lite checks Node.js first. Canceling leaves files and PATH unchanged.

For portable use, skip installation and run commands in the extracted folder. The ZIP contains the program, installer, configuration template and, for Lite, the CMD launcher. Run `geekworm-mail --licenses` for third-party notices.

### 2. Connect your mailbox

Your provider must allow IMAP and SMTP authentication with a password or app password. The bundled [config.ini](packaging/config.ini) uses Tencent Enterprise Mail as an example. See [server settings and the Gmail example](packaging/INSTALL.md#常用邮箱服务器速查) for other providers. Both direct TLS and STARTTLS are supported. OAuth 2.0 is currently unsupported.

1. Open `config.ini` in the **installation destination** using Notepad. Check the server, port, and security mode under `[imap]` and `[smtp]`.
2. Enter your email address and app password under `[mail]`. Save and close the file.
3. Double-click the launcher in the table above. Check that both IMAP and SMTP logins succeed. This check does not fetch or send mail.

Geekworm Mail protects the password with Windows DPAPI before checking the login. Reopen the file and verify that `password =` is empty. You can also use [hidden input](packaging/USAGE.md#多账号和高级配置). Never share your password with an AI assistant.

### 3. Connect an AI client

**Codex and WorkBuddy** support command-line registration. Both have been tested for discovery of all nine tools. Open a new Command Prompt, run the command for each client you use, and restart the client.

| Client | Registration command |
| --- | --- |
| Codex | `geekworm-mail --register codex` |
| WorkBuddy | `geekworm-mail --register workbuddy` |

**Other clients with local MCP support over stdio** can be configured manually. Run the following command to get the exact paths and arguments for your installation.

```cmd
geekworm-mail --mcp-config
```

For clients that use `mcpServers` JSON, merge the `geekworm_mail` entry into your existing configuration. In a settings form, select local stdio and copy the printed `command` and each item in `args` in order. Configure each client once and verify that it can discover the tools.

Try these requests after connecting.

> List new inbox messages, newest first.
>
> Find messages mentioning both X1017 and CRC. How did we reply last time?
>
> Draft an English reply to the second message and include a Chinese translation for review. Do not send it yet.

## Use the command line

No AI client is required. These commands show help, check sync status, fetch new mail, and search the local cache.

```cmd
geekworm-mail --help
geekworm-mail sync status
geekworm-mail search --latest
geekworm-mail search X1017 CRC --match all
```

## Tools

| MCP tool | CLI | Purpose |
| --- | --- | --- |
| `mail_search` | `search` | Search cached mail or add `--latest` to fetch new messages |
| `mail_get` | `get` | Read bodies, quoted text, and headers |
| `mail_thread` | `thread` | Follow message references within the selected account |
| `mail_media` | `media` | Download attachments, inline images, and original EML files |
| `mail_send` | `send` | Preview, save an IMAP draft, submit with approval, reply, or reply all |
| `mail_sync` | `sync` | Check progress, sync changes, or backfill history |
| `mail_move` | `move` | Move or restore exact copies |
| `mail_delete` | `delete` | Move to Trash only |
| `mail_folder` | `folder` | List, create or rename folders |

## Data and safety

- Local data lives in `%LOCALAPPDATA%\Geekworm\Mail`. Your AI client may receive requested mail and attachments. Follow your organization's data handling policies.
- Review the preview before confirming a send, draft, move, or folder change. Deleting a message moves it to Trash. SMTP acceptance does not guarantee delivery. Verify uncertain outcomes before resubmitting.
- Disconnect MCP, back up the old program, and keep your complete `config.ini` when upgrading. See [upgrades and rollback](packaging/INSTALL.md#升级与回退) and [unregistering and uninstalling](packaging/INSTALL.md#取消注册和卸载).

## Build from source

Development and packaging use Windows x64, the .NET Framework 4.x C# compiler, Node.js, PowerShell 7 and OpenSSL from Git for Windows. Use a clean checkout and keep personal settings out of `build/` and `dist/`.

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

## Optional Geekworm Mail skill

Copy the contents of [skill/](skill/) into `%USERPROFILE%\.codex\skills\geekworm-mail`. Copy profile.example.md and signature.example.html from references to the installed skill root as `profile.md` and `signature.html`. Set your account, CC rules and full sign-off. Preserve your profile and signature on upgrades and keep credentials out of them.

Restart Codex and try “$geekworm-mail list new mail” in a fresh chat. The assistant adds the signature before preview. Direct CLI and MCP calls leave the body unchanged.

## Project references

- [Installation](packaging/INSTALL.md) · [User guide](packaging/USAGE.md) (Chinese)
- [Requirements](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [Technical design](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [Attachment checks](docs/ACCEPTANCE.md#附件五个场景) · [Acceptance records](docs/ACCEPTANCE.md)
- [Source](src/) · [Tests](tests/) · [Packaging](packaging/)
