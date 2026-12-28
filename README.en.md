# Geekworm Mail

[简体中文](README.md) · **English** · [Windows downloads](https://github.com/geekworm-com/geekworm-mail/releases)

Manage IMAP and SMTP accounts from PowerShell, Codex, or WorkBuddy. The CLI and local MCP server share accounts, a searchable SQLite cache, and attachments. Mail syncs on demand over IMAP. Outgoing messages use SMTP. MCP runs over standard input and output without a background service or listening port.

## Choose a download

Starting with `0.1.0`, both editions use the same three-part version. Small changes and fixes increment the patch number (`0.1.1`), new features increment the minor number (`0.2.0`), and major releases increment the major number (`1.0.0`).

Pick one Windows x64 ZIP under **Assets** on the [Releases page](https://github.com/geekworm-com/geekworm-mail/releases). The automatic source archives require a build.

| ZIP name contains | Requirements | Double-click to start |
| --- | --- | --- |
| **standalone** | Includes Node.js 26.15.1. Recommended for most users. | `geekworm-mail.exe` |
| **lite** | Requires Windows x64 Node.js 24 or later. Tested with 24.14.1. | `geekworm-mail.cmd` |

Starting with 0.5.0, Lite's `install.exe` checks the Node.js version and architecture on PATH before changing your user PATH. It reports problems and stops without installing Node.js. Lite also checks the runtime at startup.

`--help`, `--version`, `--check`, `--status`, `--register`, `--unregister` and `--uninstall` now print readable text (help in Chinese). Append `--json` in scripts. Mail commands and `--mcp-config` still output JSON.

Both editions include the application dependencies and provide the same nine tools. Neither requires npm setup. For Lite, run `node -v` and make sure your AI client can also find Node.js. Starting with 0.3.1, installation, hidden password entry, credential protection and mail operations run without PowerShell. The embedded helper uses Windows .NET Framework 4.x and current-user DPAPI. Existing credentials remain usable under the same Windows user on the same computer.

## First launch

1. Verify the ZIP checksum. Extract one edition to a dedicated private folder such as `D:\Geekworm-Mail`. Double-click **`install.exe`** to add that folder to your user PATH. Skip this step for portable use. No administrator rights are required.
2. Open the adjacent `config.ini` in Notepad. Check both server settings, then enter your email and an app-specific password, then save and close the editor.
3. Double-click the launcher listed above. Check both IMAP and SMTP login results. The check does not sync mail or send a test message.
4. Reopen the file and check that the password field is blank. Remove any remaining plaintext immediately if import failed.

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

Before testing login, the app stores the password using Windows DPAPI and clears the INI password field. Editor backups and sync history may retain plaintext. To avoid writing a password to disk, use the hidden console prompt with `--credential name@example.com set` after configuring the account with `--configure accounts.json`. Never give the password to an AI client.

## Mail servers

The included [config.ini](packaging/config.ini) specifies the host, port, and security mode independently for IMAP and SMTP. The template uses Tencent Exmail. Both new installations and upgrades require a complete config.ini with [mail], [imap], and [smtp]. Each server section requires host, port, and security. Replace mail-only files with the full template, enter the email address, and check both endpoints. A saved credential remains usable for the same Windows profile and unchanged connection settings.

Choose `ssl` for implicit TLS or `starttls` for a mandatory TLS upgrade before authentication. Re-enter the app password after changing hosts, ports, or security modes. Both protocols use the full email address and the same credential. OAuth 2.0 is outside this release.

For [Gmail](https://developers.google.com/workspace/gmail/imap/imap-smtp), use imap.gmail.com on 993 with `ssl` and smtp.gmail.com on 587 with `starttls` or 465 with `ssl`. Your account must permit [app passwords](https://support.google.com/mail/answer/185833?hl=en). See the [provider settings table and Gmail example](packaging/INSTALL.md#常用邮箱服务器速查).

## Connect an AI client

### CLI registration (0.4.0 and later)

Open a new Command Prompt after installation. Register either or both clients and restart the affected clients.

```cmd
geekworm-mail --register codex
geekworm-mail --register workbuddy
geekworm-mail --status
```

Registration updates the current user's `geekworm_mail` entry. Codex uses `%CODEX_HOME%\config.toml` or defaults to `%USERPROFILE%\.codex\config.toml`. WorkBuddy uses `%USERPROFILE%\.workbuddy\mcp.json`. Status reports the version, program location, user PATH membership and configuration state for both clients. It does not test mail login or live connections. Conflicting entries are preserved.

Use `geekworm-mail --unregister codex` or `geekworm-mail --unregister workbuddy` to disconnect one client. To remove the program, close all clients, run `geekworm-mail --uninstall` in the program folder and review the list. Run `geekworm-mail --uninstall --confirmed` to remove matching registrations, the user PATH entry and listed program files. Personal settings, mail, credentials and skills remain. Standalone removal is scheduled after exit. Verify that the listed EXE is gone. If it remains, close the clients and retry.

### Manual configuration

Restart Command Prompt and your AI clients after installation. One installation serves multiple clients. Configure each client separately.

```cmd
where.exe geekworm-mail
geekworm-mail --mcp-config
```

The command prints ready-to-copy `mcpServers` JSON with absolute paths and no credentials. Merge the `geekworm_mail` entry into WorkBuddy's existing servers. For Codex, use the TOML example with the printed `command` and `args`. If you move the folder, remove the old user PATH entry, run the installer again and update each client.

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
| `mail_send` | `send` | Preview, save an IMAP draft, submit with approval, reply, or reply all |
| `mail_sync` | `sync` | Check progress, sync changes, or backfill history |
| `mail_move` | `move` | Move or restore exact copies |
| `mail_delete` | `delete` | Move to Trash only |
| `mail_folder` | `folder` | List, create or rename folders |

Use `folder list` to check paths. Preview changes, review targets, then explicitly confirm once. Moving and restoring require native IMAP MOVE. Use `send --draft <previewId> --confirmed` to save a server draft without sending. See [examples](packaging/USAGE.md).

## PowerShell examples

After installation you can run `geekworm-mail --check` in Command Prompt. For the optional PowerShell examples below, select the launcher for your edition in the extracted folder.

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

Both editions use `%LOCALAPPDATA%\Geekworm\Mail` for the current Windows user. Treat cached messages, attachments, and submission records as sensitive. Keep local data and personal configuration files out of Git. Before upgrading, finish pending sends, disconnect MCP, back up the old program, and verify that your configuration contains all three sections. Update the MCP command and arguments when switching editions.

## Build from source

Development and packaging use Windows x64, the .NET Framework 4.x C# compiler, Node.js, PowerShell 7 and OpenSSL from Git for Windows. Use a clean checkout and keep personal settings out of `build/` and `dist/`.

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

## Optional Geekworm Mail skill

Copy the contents of [skill/](skill/) into `%USERPROFILE%\.codex\skills\geekworm-mail`. Copy profile.example.md and signature.example.html from references to the installed skill root as `profile.md` and `signature.html`. Set your account, CC rules and full sign-off. Preserve your profile and signature on upgrades and keep credentials out of them.

Restart Codex and try “$geekworm-mail list new mail” in a fresh chat. The assistant adds the signature before preview. Direct CLI and MCP calls leave the body unchanged.

## Project references

- [Installation](packaging/INSTALL.md) · [User guide](packaging/USAGE.md) (Chinese)
- [Requirements](docs/Geekworm-Mail-MCP-V1.0-需求规格说明书.md) · [Technical design](docs/Geekworm-Mail-V1.0-技术设计与开发计划.md)
- [Attachment checks](docs/ACCEPTANCE.md#附件五个场景) · [Acceptance records](docs/ACCEPTANCE.md)
- [Source](src/) · [Tests](tests/) · [Packaging](packaging/)
