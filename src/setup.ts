import { Store, Account } from './store'
import { MailError, address } from './model'
import { connection } from './imap'
import { smtpTransport } from './send'

function failure(e: unknown) {
  const err = e as {
    tlsFailed?: boolean
    authenticationFailed?: boolean
    code?: string
    cause?: { code?: string }
  }
  const code = err.code || err.cause?.code || ''
  if (err.authenticationFailed || code === 'EAUTH') return 'LOGIN_FAILED'
  if (err.tlsFailed || /CERT|TLS|SSL|SELF_SIGNED/.test(code)) return 'TLS_FAILED'
  if (/TIMEOUT|TIMEDOUT/.test(code)) return 'TIMEOUT'
  return 'CONNECTION_FAILED'
}

export async function check(email?: string, allowDisabled = false) {
  const s = new Store()
  let owners: Account[]
  try {
    if (email) {
      const owner = allowDisabled ? s.configured(email) : s.account(address.parse(email))
      if (!owner) throw new MailError('ACCOUNT_NOT_CONFIGURED')
      owners = [owner]
    } else owners = s.accounts().map((a) => s.account(a.address))
    if (!owners.length) throw new MailError('NO_ACCOUNTS')
  } finally {
    s.close()
  }
  const accounts = []
  for (const owner of owners) {
    try {
      accounts.push(await probe(owner))
    } catch (e) {
      const error = e instanceof MailError ? e.message : 'CONNECTION_FAILED'
      accounts.push({ address: owner.address, imap: error, smtp: error, complete: false })
    }
  }
  return accounts.length === 1 ? accounts[0] : { accounts, complete: accounts.every((a) => a.complete) }
}

export async function probe(owner: Account, password?: string) {
  const c = connection(owner, password)
  const t = smtpTransport(owner, password)
  const [imap, smtp] = await Promise.all([
    (async () => {
      try {
        await c.connect()
        return 'OK'
      } catch (e) {
        return failure(e)
      } finally {
        c.close()
      }
    })(),
    (async () => {
      try {
        await t.verify()
        return 'OK'
      } catch (e) {
        return failure(e)
      } finally {
        t.close()
      }
    })(),
  ])
  return { address: owner.address, imap, smtp, complete: imap === 'OK' && smtp === 'OK' }
}

const hints: Record<string, string> = {
  OK: '登录成功',
  INVALID_CODEX_CONFIG:
    '无法解析 Codex 的 config.toml。运行 geekworm-mail --status 查看路径，先备份，再检查格式和重复配置项。',
  INVALID_WORKBUDDY_CONFIG:
    '无法解析 WorkBuddy 的 mcp.json。运行 geekworm-mail --status 查看路径，先备份，再检查括号、逗号和重复配置项。',
  CLIENT_ENTRY_CONFLICT:
    '客户端已有不同的 geekworm_mail 配置。运行 geekworm-mail --status 核对路径，确认不再使用旧配置后，在客户端移除旧条目再注册。',
  CLIENT_CONFIG_CHANGED:
    '操作期间客户端配置发生变化。请关闭客户端和配置文件编辑器，用 geekworm-mail --status 核对现状后再操作。',
  UNSAFE_CLIENT_CONFIG:
    '客户端配置不是普通的独立文件。请运行 geekworm-mail --status 查看路径，并在客户端手动管理 geekworm_mail。',
  UNSUPPORTED_CODEX_CONFIG:
    '无法安全修改此格式的 config.toml。请在 Codex 的 MCP 设置中手动管理 geekworm_mail。',
  UNSUPPORTED_CLIENT_CONFIG: '无法在保留其他配置的同时修改此文件。请在客户端手动管理 geekworm_mail。',
  UNSAFE_INSTALL_LOCATION: '无法确认安装目录。请保留程序原文件名，把完整发布包解压到专用目录后再操作。',
  PATH_CHECK_FAILED:
    '无法读取或更新用户 PATH。请检查 Windows 用户环境变量及临时目录写入权限，再用 geekworm-mail --status 核对状态。',
  NO_ACCOUNTS:
    '尚未配置邮箱。请在程序同目录的 config.json 中填写 email 和客户端专用密码 password，保存后重新检查。',
  ACCOUNT_NOT_CONFIGURED: '未找到指定邮箱。请核对 config.json 中的 email 和当前 Windows 用户。',
  NO_LOCAL_APP_DATA:
    '找不到本地数据目录。请检查 Windows 用户环境变量 LOCALAPPDATA 是否指向有效的绝对路径。',
  CACHE_BUSY: '本地邮件缓存正被占用。请等待其他邮件任务完成后再检查。',
  INCOMPATIBLE_DATABASE:
    '当前版本无法读取此邮件数据库。请保留数据目录，改用与数据库匹配的程序版本，切勿删除数据库。',
  CREDENTIAL_TARGET_CHANGED:
    '已保存的密码与当前服务器不匹配。请先核实服务器地址，再重新填写客户端专用密码。',
  MCP_START_FAILED:
    'MCP 启动失败。请在安装目录运行 geekworm-mail --check 检查邮箱配置，并核对客户端的启动命令。',
  INVALID_INPUT: '命令参数有误。请运行 geekworm-mail --help 查看用法。',
  LOCAL_OPERATION_FAILED:
    '本地操作未完成。请检查文件占用、目录写入权限和磁盘空间。若问题持续，请将错误代码提供给管理员。',
  INVALID_CONFIG:
    '请检查 config.json 的 accounts 数组、邮箱地址、重复账号、默认账号及每组服务器的 host、port、security（ssl 或 starttls）。',
  CONFIG_EXISTS: '已有 config.json。需要重置时请先确认，再运行 --init --force 备份并重建。',
  SYNC_BUSY: '同步正在进行中，请等待同步完成后再修改配置。',
  CONFIG_MISSING: '找不到 config.json，请运行 geekworm-mail --init 或 --settings。',
  CONFIG_CHANGED: '配置已被其他程序修改，请关闭设置窗口后重新打开。',
  CONFIG_PASSWORD_PENDING: '请先清空 config.json 中的密码，再备份重建。',
  SELECT_ACCOUNT: '请指定 --account 或设置一个默认邮箱。',
  CREDENTIAL_UNAVAILABLE: '无法读取本机凭据，请在 config.json 重新填写客户端专用密码。',
  CREDENTIAL_HELPER_FAILED:
    'Windows 凭据组件无法运行。请检查 .NET Framework 4.x、本机临时目录权限和应用控制策略。',
  CREDENTIAL_DECRYPT_FAILED: '凭据解密失败。请确认使用原 Windows 用户和电脑，必要时重新配置专用密码。',
  CREDENTIAL_SAVE_FAILED: '凭据未保存。请检查当前用户的 DPAPI 和数据目录写入权限。',
  LOGIN_FAILED: '登录失败。请确认邮箱已开启对应的收发服务，核对邮箱地址和客户端专用密码或授权码。',
  TLS_FAILED:
    '无法建立加密连接。请核对系统时间及服务商提供的端口、加密方式和服务器地址。若仍失败，请联系邮箱管理员检查证书。',
  TIMEOUT: '连接超时。请检查网络是否正常，并确认防火墙允许连接配置的邮件端口。',
  CONNECTION_FAILED: '连接失败。请检查网络，并核对 config.json 中对应的服务器地址和端口。',
}
export function explain(code: string, command?: string) {
  if (process.platform === 'darwin') {
    const mac: Record<string, string> = {
      UNSAFE_INSTALL_LOCATION: '请通过 ~/.local/bin/geekworm-mail 卸载，并核对安装目录的所有者和类型。',
      INSTALL_CONFLICT:
        '安装文件已更改或存在同名文件。请核对 ~/.local/bin/geekworm-mail 和 ~/.local/share/geekworm-mail，保留个人文件后再试。',
      UNINSTALL_PREVIEW_REQUIRED:
        '请先运行 geekworm-mail --uninstall 查看最新清单，再加 --confirmed 确认。',
      INVALID_CODEX_HOME: '请将 CODEX_HOME 设置为绝对路径。',
      NO_ACCOUNTS:
        '请在 ~/Library/Application Support/Geekworm Mail/config.json 中填写邮箱，再运行 --credential <邮箱> set。',
      ACCOUNT_NOT_CONFIGURED: '未找到指定邮箱，请核对 config.json 中的 email。',
      CONFIG_MISSING: '找不到 config.json，请运行 geekworm-mail --init。',
      CONFIG_CHANGED: '配置已变化，请重新读取 config.json。',
      INVALID_DATA_DIRECTORY: '请检查 Geekworm Mail 数据目录的类型和所有者。',
      CREDENTIAL_UNAVAILABLE: '请在终端运行 geekworm-mail --credential <邮箱> set 设置客户端密码。',
      CREDENTIAL_SAVE_FAILED: '请检查用户数据目录的写入权限。',
      UNSUPPORTED_COMMAND: '当前 macOS 版本不支持此命令，请查看 --help。',
    }
    if (code === 'INVALID_INPUT' && (command === '--register' || command === '--unregister'))
      return '请运行 geekworm-mail ' + command + ' codex。'
    if (mac[code]) return mac[code] + '（错误代码 ' + code + '）'
  }
  const pos = /^JSON_SYNTAX_(\d+)_(\d+)$/.exec(code)
  if (pos)
    return 'config.json 第 ' + pos[1] + ' 行第 ' + pos[2] + ' 列附近有语法错误，请检查引号和逗号。'
  if (code === 'OK') return hints.OK
  const usage: Record<string, string> = {
    '--register':
      '请指定客户端，例如 geekworm-mail --register codex 或 geekworm-mail --register workbuddy。',
    '--unregister':
      '请指定客户端，例如 geekworm-mail --unregister codex 或 geekworm-mail --unregister workbuddy。',
    '--uninstall': '请先运行 geekworm-mail --uninstall 查看清单，确认后再加 --confirmed。',
    '--check': '请运行 geekworm-mail --check，邮箱和密码请在 config.json 中填写。',
    '--status': '请运行 geekworm-mail --status 查看注册状态，无需指定客户端。',
  }
  const help = code === 'INVALID_INPUT' && command ? usage[command] : undefined
  return (help ?? hints[code] ?? '请记录错误代码并联系管理员。') + '（错误代码 ' + code + '）'
}
