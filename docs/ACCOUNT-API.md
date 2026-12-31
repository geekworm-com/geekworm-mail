# Geekworm Mail 0.12.1 本地集成接口

面向网页后端及桌面应用。0.11.0 没有 account 子命令。调用方启动本地子进程，不需要 HTTP 服务、终端模拟、配置文件编辑或重启宿主服务。

0.13.0 开发版的工具声明、清单摘要和旧会话处理见[工具发现联调](MCP-DISCOVERY.md)。现有账号 API 保持版本 1。

## 接入顺序

1. 用固定可执行文件运行 `geekworm-mail capabilities`，检查 `data.apiVersion === 1`、`features.accountManagement` 与 `features.customDataDir`。程序版本见 data.version。发现失败时提示升级，禁止回退到个人默认目录。
2. 从已认证会话取得内部用户编号，后端为其选择独立、持久的绝对路径。macOS 使用本人所有、权限 0700 的目录。以下所有调用以 `geekworm-mail --data-dir <绝对路径>` 开头。macOS 可直接使用已安装的 `~/.local/bin/geekworm-mail`（程序须先展开绝对路径），也可用 Node 运行已解压的 geekworm-mail.cjs。
3. 空目录可直接 `account list`、`account presets`、`account test --stdin` 和 `account add --stdin`。无需 --init。按需测试连接，保存本身不登录。表单提交及测试分别传入密码，后端不存副本。
4. 在同一目录启动 `mcp`。工具每次调用重新读取配置，新建连接时使用当前凭据。正在执行的请求不会中途更换账号或连接。更换数据目录必须启动对应进程，升级程序须重新连接 MCP。

## 0.12.1 接入注意事项

- 运行 `geekworm-mail --data-dir <绝对路径> --mcp-config`，原样使用返回的 command 和 args。旧版生成的配置可能遗漏目录，升级后请重新生成并重连。不要让不同用户共享同一个 MCP 进程。
- 停用期间仍可改密、清除密码、测试临时配置，或显式运行 `account check --account <邮箱>`。这些操作都不会启用账号。批量检查及日常邮件操作只使用启用账号。
- 同一邮箱更换 IMAP 主机、端口或连接方式后，请清空界面上的旧引用和分页游标，按需重新同步。切回原来源可恢复原缓存和进度。只改 SMTP 或密码不影响收件缓存。升级前已经混在一起的记录没有逐封来源信息，无法自动拆分。

## 命令契约

以规范化邮箱地址作为账号键，`E` 代表 `--account user@example.invalid` 两个参数。邮箱地址变更请新增账号并按需移除旧配置。所有命令向 stdout 写单个 UTF-8 JSON。退出码 0 对应 `{"status":"ok","data":{...}}`。非零也要解析 stdout，partial 的 data 含可用结果，error 的 code 用于分支处理。进程超时、无 JSON 或写操作结果未知时先重新查询，不自动重试。

| 后端操作 | account 后的参数 | 输入和结果 |
| --- | --- | --- |
| 服务商 | `presets` | providers 数组，含 label、imap、smtp，自定义项仅 label |
| 列表和凭据状态 | `list`、`status E` | accounts 数组，每项含 email、name、enabled、default、passwordConfigured。凭据存在不等于登录成功 |
| 编辑回填 | `get E` | 返回单个账号配置，不返回密码。缺省 enabled 表示启用 |
| 保存前验证 | `test --stdin` | 完整账号对象和临时 password。服务端参数与保存相同，不写入配置或凭据 |
| 新建 | `add --stdin` | 完整账号对象，可含 password，返回 accounts 中的新增项 |
| 编辑 | `update E --stdin` | 仅传变化字段。修改服务器时同时给出完整服务器对象和新密码。未改密码时省略 password |
| 设默认或停启 | `set-default E`、`disable E`、`enable E` | 返回变更后账号摘要。停用取消默认并保留缓存及凭据 |
| 改密与清除 | `set-password E --stdin`、`clear-password E` | 改密只传含 password 的对象。清除无需输入，返回 passwordConfigured=false |
| 已保存账号验连 | `check E` | 与 test 相同，分别返回 imap、smtp 和 complete。两者为 OK 才表示均通过。省略 E 检查所有启用账号，多账号时返回 accounts 数组 |
| 移除 | `remove E` | 返回 removed 地址，保留本地凭据及历史缓存。需要清除凭据时先 clear-password，移除不会删除服务器邮件 |

完整账号对象示例（临时密码由表单在内存中补入）。security 只接受 ssl 或 starttls，端口为数字。不要把 presets 的 label 提交为账号字段。

```json
{
  "email": "support@example.invalid",
  "name": "售后",
  "default": true,
  "imap": {"host": "imap.example.invalid", "port": 993, "security": "ssl"},
  "smtp": {"host": "smtp.example.invalid", "port": 465, "security": "ssl"}
}
```

常见错误有 DUPLICATE_ACCOUNT、ACCOUNT_NOT_CONFIGURED、INVALID_CONFIG、CREDENTIAL_TARGET_CHANGED、CONFIG_CHANGED、SYNC_BUSY。配置冲突时重读再编辑。验连分别处理 LOGIN_FAILED、TLS_FAILED、TIMEOUT 和 CONNECTION_FAILED。密码错误不能从网络故障推断。

## Node.js 后端示例

以下函数只演示新增及测试，其他路由应同样固定子命令。不要把任意命令、路径、环境变量或参数数组交给浏览器选择。

```js
import { spawn } from 'node:child_process'
import { once } from 'node:events'

async function configure(binary, privateDir, account, testOnly) {
  const child = spawn(binary, ['--data-dir', privateDir, 'account',
    testOnly ? 'test' : 'add', '--stdin'], {
    shell: false, stdio: ['pipe', 'pipe', 'ignore'], timeout: 60000
  })
  const done = once(child, 'close')
  let out = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk })
  child.stdin.on('error', () => {}) // 早退时仍读取结构化错误
  child.stdin.end(JSON.stringify(account))
  const [exit] = await done
  if (exit === null || !out) throw new Error('RESULT_UNKNOWN')
  return JSON.parse(out)
}
```

## 用户边界

- 浏览器使用 HTTPS、后端校验会话及账号归属，禁止记录请求体。仅允许管理员审核的服务器地址与端口，避免开放任意内网连接。不要把密码放入 URL、命令行、聊天、MCP 或日志。macOS 凭据为可逆编码。
- 数据目录提供数据分区。若用户可以在同一系统账号下任意执行命令或读取文件，仍可能绕过分区。需要操作系统权限或沙箱约束。用户工具不得访问其他分区、凭据目录或宿主默认 MCP。媒体导出、正文文件和待发附件均须由宿主限制路径。
- 管理页面直接调用以上 CLI。模型仅使用 mail_accounts 的 list/status。日常邮件工具复用同一目录，禁止用浏览器提供的账号或 ref 决定目录。上层负责共享邮箱授权和自动转发任务范围。这里不提供登录、跨用户 ACL 或常驻服务。
