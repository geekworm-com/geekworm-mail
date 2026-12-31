# Geekworm Mail

[简体中文](README.md) · **English** · [Latest release](https://github.com/geekworm-com/geekworm-mail/releases/latest) · [Windows setup](packaging/INSTALL.md) · [macOS setup](packaging/macos/INSTALL.md)

**Geekworm Mail is a local email MCP server and command-line tool (CLI) for Windows and macOS.** Work in natural language with Codex, WorkBuddy, or any client that supports local MCP over stdio. You can also run commands directly and use JSON results in scripts. Both modes share the same accounts and cache.

## Download 0.13.0

**[Windows x64 ZIP](https://github.com/geekworm-com/geekworm-mail/releases/download/v0.13.0/Geekworm-Mail-0.13.0-win-x64.zip)** · **[macOS ZIP](https://github.com/geekworm-com/geekworm-mail/releases/download/v0.13.0/Geekworm-Mail-0.13.0-macos.zip)**

**Upgrading to 0.13.0**　This release adds four local read-only tools and keeps the original 13 tools and CLI commands. Reconnect MCP after upgrading and check that all 17 tools appear.

**Upgrading to 0.12.0**　Use `mail_draft` to save drafts. The old send draft mode has been removed. Forwarding supports preauthorized tasks. Use `--data-dir` to select a separate store. See the [account API](docs/ACCOUNT-API.md) and [usage guide](packaging/USAGE.md) in Chinese.

Read the included `INSTALL.md` first. Both platforms require local Node.js 22.23.4+ with SQLite and FTS5.

**macOS** supports CLI and local MCP. Intel Macs and a cold launch from Finder remain unverified.

**Windows x64** also requires .NET Framework 4.x. The installer checks the system runtime first, then the one bundled with WorkBuddy. If SQLite and FTS5 checks pass, no additional setup is needed. Otherwise install [Node.js LTS for Windows x64](https://nodejs.org/en/download) with Add to PATH enabled and click 重新检测 (Retry).

## Key features

- **On-demand sync and full-text search.** Fetch new mail over IMAP and search cached subjects and bodies locally with SQLite FTS5. Opening a client does not fetch mail. Reading preserves unread status by default.
- **Threads and duplicate detection.** Follow references within the selected account and see missing or ambiguous links. If a Message-ID is missing or invalid, a SHA-256 fingerprint helps identify possible copies without inferring reply relationships.
- **Attachments and replies.** Download attachments, inline images, and original EML files. Attach local files, save drafts to the server, or preview and confirm before sending via SMTP.
- **Multiple accounts, one installation.** Clients running under the same OS user share accounts and cached mail. No separate database server or background service is required.
- **Incoming mail encoding (0.10.4).** When parsing bodies labeled UTF-8, Geekworm Mail recovers characters such as 🌐 from CESU-8 surrogate pairs found in some Foxmail messages. Existing cached messages are unchanged.
- **Quoted replies (0.10.0).** Replies, reply-all messages and reply drafts include the selected message after your signature, including its existing history. Referenced CID images are embedded when available. Ordinary attachments are excluded. Use `quote: false` or `send --json draft.json --no-quote` to omit the quote while retaining thread headers.
- **One message, two formats.** HTML and Markdown produce HTML and plain-text alternatives in one message, including the signature. Plain-text messages stay plain.
- **Body previews (0.10.0).** Search and thread items use `preview` in place of `summary`. It contains the first 240 characters of the plain-text body. Full-text search still covers the entire body. AI clients can summarize messages on demand. Geekworm Mail does not store AI summaries.
- **Sender priority.** Search, read and thread results include `priority`. The optional skill lists high-priority messages first and groups unmarked messages with normal ones.

## macOS quick start

Open Terminal in the extracted folder. Omit `--register codex` for CLI-only use. The installer leaves your PATH unchanged.

```sh
./install.command --register codex
~/.local/bin/geekworm-mail --init
```

Enter your address and server settings in `~/Library/Application Support/Geekworm Mail/config.json`. Leave the password field empty. Replace the example address below and enter your app password at the hidden prompt.

```sh
~/.local/bin/geekworm-mail --credential user@example.com set
~/.local/bin/geekworm-mail --check
~/.local/bin/geekworm-mail --status
```

**macOS stores app passwords in reversible Base64. Anyone who can read the credential files can recover the passwords.** Protect your data and backups. Reopen Codex after registration. To upgrade or roll back, rerun the installer from a compatible package. Preview removal with `~/.local/bin/geekworm-mail --uninstall` and add `--confirmed` after review.

## Windows quick start

### 1. Choose how to install

The ZIP includes [INSTALL.md](packaging/INSTALL.md). Installation and registration do not require mailbox credentials.

**Ask an AI client to install.** Provide the local path to the extracted guide and specify your client.

> Read D:\Downloads\Geekworm-Mail\INSTALL.md, install Geekworm Mail and register it with Codex. Preserve existing settings. Do not read passwords, fetch mail or send messages.

Alternatively, run `start "" /wait ".\install.exe" --silent --register codex` in Command Prompt from the extracted folder. Substitute `workbuddy` to register WorkBuddy. See [AI installation steps and exit codes](packaging/INSTALL.md#让-ai-安装) (Chinese).

**Install manually.** Double-click `install.exe`. Hover over the Node.js row to see its path. Choose a folder and optionally select Codex, WorkBuddy or both. Existing registrations stay unchanged. Mailbox settings open by default after installation. Other local stdio clients can use the [launch configuration](packaging/INSTALL.md#接入-codex-或-workbuddy) printed by `geekworm-mail --mcp-config`.

### 2. Set up mailboxes in the desktop app

1. **Open settings.** Choose **Geekworm Mail → 邮箱设置** from the Start menu, double-click `geekworm-mail.cmd` in the installation folder, or run `geekworm-mail --settings` in a new Command Prompt.
2. **Add a mailbox.** The list may be empty on first launch. Click **添加邮箱** (Add mailbox) and choose a provider such as Tencent Exmail, Gmail or QQ Mail. Select **自定义** (Custom) if yours is missing.
3. **Enter your credentials.** Enter your full email address and the authorization code or app password issued by your provider in **客户端密码** (Client password). Enter it directly in the window and keep it out of AI chats.
4. **Verify both servers.** Check the host, port and encryption settings for **IMAP 收件** (incoming) and **SMTP 发件** (outgoing). For a custom provider, fill in both rows using its settings.
5. **Test and save.** Click **测试连接** (Test connection) and review both login results. If either fails, check that server’s settings and your app password. Once both pass, click **保存** (Save). Testing does not fetch mail, send messages or save changes. Windows encrypts the saved password.
6. **Choose a default.** Repeat the steps for additional accounts. Select the mailbox you use most and click **设为默认** (Set as default). Look for **是** (Yes) in the **默认** column. Geekworm Mail uses this mailbox when no account is specified.

Select a saved mailbox and click **检查连接** (Check connection) to retest it, or **编辑** (Edit) to change its settings. Leave the password blank to reuse it if the address and server settings are unchanged. Click **打开配置目录** (Open configuration folder) to find `config.json`.

Restart your registered AI client. Version 0.12.1 exposes 13 mail tools and 0.13.0 exposes 17.

### 3. Multiple accounts and CLI setup

Each account has independent IMAP and SMTP hosts, ports, and security settings. You can specify a mailbox address in your AI request. Password authentication, direct TLS and mandatory STARTTLS are supported. OAuth 2.0 is currently unsupported.

Installation and opening Settings create a missing `config.json` beside the program. Portable users can run `geekworm-mail --init` to generate empty Tencent Exmail and Gmail examples without overwriting existing settings. See [account setup](packaging/INSTALL.md#邮箱配置) and [advanced options](packaging/USAGE.md#多账号和高级配置) (Chinese).

## Examples

> List new inbox messages, newest first.
>
> Find messages mentioning both X1017 and CRC. How did we reply last time?
>
> Draft an English reply to the second message and include a Chinese translation for review. Do not send it yet.

## Use the command line

No AI client is required. These commands show help, check sync status, fetch new mail, and search the local cache.

```cmd
geekworm-mail --help --json
geekworm-mail --accounts
geekworm-mail --check --account a@example.invalid
geekworm-mail sync status
geekworm-mail search --latest
geekworm-mail search X1017 CRC --match all
geekworm-mail search CRC --account a@example.invalid
```

## Tools

| MCP tool | CLI | Purpose |
| --- | --- | --- |
| `mail_search` | `search` | Search cached mail or add `--latest` to fetch new messages |
| `mail_get` | `get` | Read bodies, quoted text, and headers |
| `mail_thread` | `thread` | Follow message references within the selected account |
| `mail_media` | `media` | Download attachments, inline images, and original EML files |
| `mail_send` | `send` | Compose, reply, reply all, forward, or send a saved draft |
| `mail_accounts` | `account list/status` | Read account and credential status |
| `mail_flags` | `flags` | Read, unread, star and IMAP keywords |
| `mail_stats` | `stats` | Grouped counts, local by default |
| `mail_draft` | `draft` | List, read, create, update and trash IMAP drafts |
| `mail_sync` | `sync` | Check progress, sync changes, or backfill history |
| `mail_move` | `move` | Move or restore exact copies |
| `mail_delete` | `delete` | Move to Trash only |
| `mail_folder` | `folder` | List, create or rename folders |

### Read-only tools added in 0.13.0

These four tools query the local cache. Cached results may be incomplete. Use `mail_search` with `latest=true` to refresh mail from the server.

| MCP tool | Equivalent CLI | Purpose |
| --- | --- | --- |
| `mail_search_local` | `search` | Search, filter and page through cached mail |
| `mail_stats_local` | `stats` | Count messages by date and group |
| `mail_sync_status` | `sync status` | Inspect sync progress and gaps |
| `mail_flags_get` | `flags get`, `flags listLabels` | Read flags or list labels |

Reconnect MCP after upgrading. Refresh the tool list if an older conversation still shows 13 tools. Run `geekworm-mail capabilities` to check for apiVersion 1 and toolSchemaVersion 2. Your client determines when approval is required.

## Data and safety

- Windows DPAPI protects each app password for the current Windows user. Each account has a separate `.dpapi` file under `%LOCALAPPDATA%\Geekworm\Mail\credentials\`. The GUI never writes plaintext passwords to JSON. A successful import clears any manually entered password fields.
- Windows data lives in `%LOCALAPPDATA%\Geekworm\Mail`. Your AI client may receive requested mail and attachments. Follow your organization's data handling policies.
- Review the preview before confirming a send, draft, move, or folder change. Deleting a message moves it to Trash. SMTP acceptance does not guarantee delivery. Verify uncertain outcomes before resubmitting.
- Keep `config.json` safe. To remove the Windows program, see [unregistering and uninstalling](packaging/INSTALL.md#取消注册和卸载).

## Build from source

Both platforms write release ZIPs to `dist/` and keep intermediate files and checksums in `build/`. Packaging preserves existing releases of the same version.

On macOS, install Node.js and OpenSSL and run `npm ci`. Use `npm test` for regression tests or `npm run package:macos` to build, test and package the release.

Windows development and packaging use Windows x64, the .NET Framework 4.x C# compiler, Node.js, PowerShell 7 and OpenSSL from Git for Windows. Use a clean checkout and keep personal settings out of `build/` and `dist/`.

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

## Optional Geekworm Mail skill

Copy [skill/](skill/) to `~/.codex/skills/geekworm-mail` on macOS or to `%USERPROFILE%\.codex\skills\geekworm-mail` on Windows. Copy profile.example.md and signature.example.html from references to the installed skill root as `profile.md` and `signature.html`. Set your account, CC rules and full sign-off. Keep credentials out of these files.

Restart Codex and try “$geekworm-mail list new mail” in a fresh chat. The assistant adds the signature before preview. Direct CLI and MCP calls leave the body unchanged.

## Project references

- [Installation](packaging/INSTALL.md) · [User guide](packaging/USAGE.md) (Chinese)
- [Requirements](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [Technical design](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [Attachment checks](docs/ACCEPTANCE.md#附件五个场景) · [Acceptance records](docs/ACCEPTANCE.md)
- [Source](src/) · [Tests](tests/) · [Packaging](packaging/)

## License

Released under the [MIT License](LICENSE). Run `geekworm-mail --licenses` for third-party notices.
