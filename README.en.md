# Geekworm Mail

[简体中文](README.md) · **English** · [Windows downloads](https://github.com/geekworm-com/geekworm-mail/releases)

Manage Tencent Exmail from PowerShell, Codex, or WorkBuddy. The CLI and local MCP server share accounts, a searchable SQLite cache, and attachments. Mail syncs on demand over IMAP. Outgoing messages use SMTP. MCP runs over standard input and output without a background service or listening port.

## Choose a download

Pick one Windows x64 ZIP under **Assets** on the [Releases page](https://github.com/geekworm-com/geekworm-mail/releases). The automatic source archives require a build.

| ZIP name contains | Requirements | Double-click to start |
| --- | --- | --- |
| **standalone** | Includes Node.js 26.15.1. Recommended for most users. | `geekworm-mail.exe` |
| **lite** | Uses an existing Windows x64 Node.js installation. Tested with 24.14.1. | `geekworm-mail.cmd` |

Both editions include the application dependencies and provide the same six tools. Neither requires npm setup. For Lite, run `node -v` and make sure your AI client can also find Node.js. Both editions use the built-in Windows PowerShell for credential protection.

## First launch

1. Verify the ZIP against its SHA-256 checksum. Extract it to a private, writable folder outside shared or synced storage, such as `D:\Geekworm-Mail`.
2. Open the adjacent `config.ini` in Notepad. Enter your email and an app-specific password, then save and close the editor.
3. Double-click the launcher listed above. Check both IMAP and SMTP login results. The check does not sync mail or send a test message.
4. Reopen the file and check that the password field is blank. Remove any remaining plaintext immediately if import failed.

```ini
[mail]
email = name@example.com
password =
```

Before testing login, the app stores the password using Windows DPAPI and clears the INI password field. Editor backups and sync history may retain plaintext. To avoid writing a password to disk, use the hidden console prompt with `--credential name@example.com set` after configuring the account with `--configure accounts.json`. Never give the password to an AI client.

## Connect an AI client

Add a local STDIO server named `geekworm_mail`. Replace the example paths with your actual paths. Each ZIP includes matching Codex and WorkBuddy configuration examples.

| Edition | Command | Arguments in order |
| --- | --- | --- |
| Standalone | `D:\Geekworm-Mail\geekworm-mail.exe` | `mcp` |
| Lite | `node` or the absolute path to node.exe | `D:\Geekworm-Mail\geekworm-mail.cjs`, `mcp` |

Reconnect and ask “Show my sync status” or “Fetch the latest inbox messages.” Starting the client does not fetch mail. Your AI client may receive message text and attachments. Follow your organization’s data handling policies.

| MCP tool | CLI | Purpose |
| --- | --- | --- |
| `mail_search` | `search` | Search cached mail or add `--latest` to fetch new messages |
| `mail_get` | `get` | Read bodies, quoted text, and headers |
| `mail_thread` | `thread` | Follow message references within the selected account |
| `mail_media` | `media` | Download attachments, inline images, and original EML files |
| `mail_send` | `send` | Preview, submit with approval, reply, or reply all |
| `mail_sync` | `sync` | Check progress, sync changes, or backfill history |

## PowerShell examples

Open PowerShell in the extracted folder and select the launcher for your edition.

```powershell
$mail = '.\geekworm-mail.exe'  # Standalone
# $mail = '.\geekworm-mail.cmd'  # Lite
& $mail --check
& $mail sync status
& $mail search --latest --folder INBOX
& $mail search X1017 CRC --match all
```

Review the sender, recipients, copies, body, signature, and attachments before approving a send. Keep manual approval enabled. SMTP acceptance confirms submission to a server. Final delivery and the Sent folder copy are separate checks. Never resubmit automatically when the outcome is unknown.

## Storage and upgrades

Both editions use `%LOCALAPPDATA%\Geekworm\Mail` for the current Windows user. Treat cached messages, attachments, and submission records as sensitive. Keep local data and personal configuration files out of Git. Before upgrading, finish pending sends, disconnect MCP, back up the old program, and preserve your configuration. Update the MCP command and arguments when switching editions.

## Build from source

Tested on Windows x64 with Node.js 24.14.1, Windows PowerShell, PowerShell 7, and OpenSSL from Git for Windows. Use a clean checkout and keep personal settings out of `build/` and `dist/`.

```powershell
npm ci --ignore-scripts
npm test
.\packaging\package.ps1
```

`npm run build` checks types, bundles the Lite CJS entry with esbuild, and creates the standalone EXE with Node.js single executable applications. `npm test` builds and runs isolated tests against local mock mail servers for both editions. Packaging checks the version and checksums, creates `dist/` as needed, and refuses to overwrite an existing version.

| Directory | Contents | Purpose |
| --- | --- | --- |
| `build/` | EXE, CJS, their SHA-256 files, and temporary build and test files | Development, testing, and packaging. Run `npm run build` to rebuild the current binaries |
| `dist/` | Standalone and Lite ZIPs and their matching .sha256 files | Deploy one ZIP after verifying its checksum and extract it to a stable path |

End users do not need `build/`. The separate upgrade and rollback test, `node tests/release.mjs`, expects `build/geekworm-mail-p5.exe` by default. Keep that historical baseline when cleaning up or pass its path as an argument. The current source cannot reproduce it.

## Project references

- [Installation](packaging/INSTALL.md) · [User guide](packaging/USAGE.md) (Chinese)
- [Requirements](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [Technical design](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [Attachment checks](docs/Geekworm-Mail-附件验证清单.md) · [Acceptance records](packaging/ACCEPTANCE.md)
- [Source](src/) · [Tests](tests/) · [Packaging](packaging/)
