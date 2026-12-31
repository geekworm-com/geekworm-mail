# Geekworm Mail macOS 安装说明

使用 macOS 13.5 及以上和本机 Node.js 22.23.4+（含 SQLite 与 FTS5），推荐 [Node.js 24 LTS](https://nodejs.org/)。安装程序不会下载 Node.js。

解压后双击 `install.command`，或在解压目录的终端运行 `./install.command`。只在明确需要注册 Codex 时运行 `./install.command --register codex`。安装不需要管理员权限，不修改 shell 配置，不连接邮箱。

程序位于 `~/.local/share/geekworm-mail/`。未将 `~/.local/bin` 加入 PATH 时，可直接使用下列命令。若使用自定义 CODEX_HOME，请在注册、查询和卸载时保持同一个绝对路径。

```sh
~/.local/bin/geekworm-mail --status
~/.local/bin/geekworm-mail --init
```

在 `~/Library/Application Support/Geekworm Mail/config.json` 中填写邮箱和服务器参数。保留空密码字段，在终端用自己的邮箱替换示例地址。

```sh
~/.local/bin/geekworm-mail --credential user@example.com set
~/.local/bin/geekworm-mail --check
~/.local/bin/geekworm-mail --register codex
```

**客户端密码按账号以可逆 Base64 编码保存。能读取凭据文件的人可以还原密码。** 请保护数据目录和备份。使用 `--credential user@example.com clear` 清除指定账号凭据。`--check` 仅检查登录。

注册后重新打开 Codex。其他支持 STDIO 的客户端可参考 `--mcp-config`。用 `--unregister codex` 取消注册。若 Node.js 路径将改变，先取消注册，再重新安装和注册。遇到同名冲突时先核对原配置，程序不会覆盖它。

升级或回退时，解压目标版本的兼容 macOS 包并再次运行安装脚本。安装文件如被手动改动会停止替换。请保留原包并事先备份数据。

卸载前先运行 `~/.local/bin/geekworm-mail --uninstall`。核对清单后运行 `~/.local/bin/geekworm-mail --uninstall --confirmed`。保留账号、凭据、邮件库、附件缓存及个人文件。

## 0.12.0 程序接入

运行 `geekworm-mail capabilities` 查看功能。可在命令前加 `--data-dir <绝对路径>`，管理命令与 MCP 须使用同一目录。密码通过子进程私有标准输入提交，详见[账号接口](https://github.com/geekworm-com/geekworm-mail/blob/main/docs/ACCOUNT-API.md)。修改配置后下一次调用生效。升级后重连 MCP 并更新 Skill，保存服务器草稿改用 mail_draft。

从 0.12.1 起，`geekworm-mail --data-dir <绝对路径> --mcp-config` 生成的启动参数保留指定目录。曾用旧版生成独立目录配置的用户请重新生成、核对参数并重连 MCP。

## 升级至 0.13.0

升级前退出正在使用邮件工具的客户端，保留原安装包并备份数据。已有账号无需重新添加。升级后重连 MCP，核对 `geekworm-mail capabilities` 返回 version 0.13.0、apiVersion 1、toolSchemaVersion 2。应发现 17 个工具。旧会话仍显示 13 个时请刷新工具列表或重新打开会话。

本地搜索、统计、同步进度和标记查询分别使用 `mail_search_local`、`mail_stats_local`、`mail_sync_status`、`mail_flags_get`。这些入口只读缓存，原有工具和 CLI 命令保持兼容。需要拉取新邮件时使用 `mail_search` 并指定 latest=true。审批行为由客户端决定。
