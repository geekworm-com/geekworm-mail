import { join } from 'node:path'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { address, server, MailError } from './model'
import { Store } from './store'
import { saveSecret } from './local'
import { connection } from './imap'
import { smtpTransport } from './send'

const file = join(__dirname, 'config.ini')

function readIni() {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) throw new MailError('INI_MISSING')
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw new MailError('INVALID_INI')
  const raw = readFileSync(file, 'utf8')
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^[#;]/.test(s))
  if (lines.shift()?.toLowerCase() !== '[mail]') throw new MailError('INVALID_INI')
  const sections = new Map<string, Map<string, string>>()
  let section = 'mail'
  sections.set(section, new Map())
  for (const line of lines) {
    const header = /^\[(imap|smtp)\]$/i.exec(line)
    if (header) {
      section = header[1].toLowerCase()
      if (sections.has(section)) throw new MailError('INVALID_INI')
      sections.set(section, new Map())
      continue
    }
    const m = /^([a-z]+)\s*=\s*(.*)$/i.exec(line)
    const keys = section === 'mail' ? ['email', 'password'] : ['host', 'port', 'security']
    const values = sections.get(section)!
    if (
      !m ||
      !keys.includes(m[1].toLowerCase()) ||
      values.has(m[1].toLowerCase()) ||
      /[\0\uFFFD]/.test(line)
    )
      throw new MailError('INVALID_INI')
    values.set(m[1].toLowerCase(), m[2])
  }
  const values = sections.get('mail')!
  if (values.size !== 2) throw new MailError('INVALID_INI')
  const password = values.get('password')!
  function endpoint(name: string) {
    const fields = sections.get(name)
    if (!fields || !fields.has('security')) throw new MailError('INI_SERVERS_REQUIRED')
    const host = fields.get('host')
    const port = fields.get('port')
    if (!host || !port || !/^\d+$/.test(port)) throw new MailError('INVALID_INI')
    return server.parse({ host, port: Number(port), security: fields.get('security')?.toLowerCase() })
  }
  const imap = endpoint('imap')
  const smtp = endpoint('smtp')
  if (!values.get('email') && !password) return
  const email = address.parse(values.get('email'))
  return { raw, email, password, endpoints: { imap, smtp } }
}

// Never apply a changed endpoint to a stored credential without a new password.
export function importIni() {
  let ini
  try {
    ini = readIni()
  } catch (error) {
    if (error instanceof MailError) throw error
    throw new MailError('INVALID_INI')
  }
  if (!ini) return
  const s = new Store()
  const tmp = file + '.' + randomUUID()
  try {
    if (!ini.password) {
      const existing = s.accounts().find((a) => a.address === ini.email)
      if (!existing) throw new MailError('CREDENTIAL_UNAVAILABLE')
      if (
        (['imap', 'smtp'] as const).some(
          (name) => JSON.stringify(existing[name]) !== JSON.stringify(ini.endpoints[name]),
        )
      )
        throw new MailError('INI_SERVER_MISMATCH')
      return ini.email
    }
    return s.write(() => {
      const current = readIni()
      if (!current?.password) return current?.email
      const { email, password, raw, endpoints: servers } = current
      const accounts = s.accounts()
      const existing = accounts.find((a) => a.address === email)
      const next = { ...existing, address: email, default: true, imap: servers.imap, smtp: servers.smtp }
      let clean = '[mail]\r\nemail = ' + email + '\r\npassword =\r\n'
      for (const name of ['imap', 'smtp'] as const) {
        const endpoint = servers[name]
        clean += `\r\n[${name}]\r\nhost = ${endpoint.host}\r\nport = ${endpoint.port}\r\nsecurity = ${endpoint.security ?? 'ssl'}\r\n`
      }
      if (!existing?.default || JSON.stringify(next) !== JSON.stringify(existing))
        s.configure([
          ...accounts.filter((a) => a.address !== email).map((a) => ({ ...a, default: false })),
          next,
        ])
      writeFileSync(tmp, clean, { flag: 'wx', flush: true })
      const secret = Buffer.from(password)
      try {
        if (readFileSync(file, 'utf8') !== raw) throw new MailError('INI_CHANGED')
        saveSecret(s.account(email), secret)
      } finally {
        secret.fill(0)
      }
      if (readFileSync(file, 'utf8') !== raw) throw new MailError('INI_CHANGED')
      renameSync(tmp, file)
      return email
    })
  } catch (e) {
    if (e instanceof MailError) throw e
    throw new MailError('INI_IMPORT_FAILED')
  } finally {
    s.close()
    rmSync(tmp, { force: true })
  }
}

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

export async function check(email?: string) {
  const s = new Store()
  const owner = (() => {
    try {
      return s.account(email)
    } finally {
      s.close()
    }
  })()
  const c = connection(owner)
  const t = smtpTransport(owner)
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
  EXE_BUSY: '卸载失败，Geekworm Mail 正在运行。\n请等待邮件任务完成，完全退出 Codex、WorkBuddy 和其他使用它的客户端（包括系统托盘中的程序），再重新预览并卸载。',
  INVALID_CODEX_CONFIG: '无法解析 Codex 的 config.toml。运行 geekworm-mail --status 查看路径，先备份，再检查格式和重复配置项。',
  INVALID_WORKBUDDY_CONFIG: '无法解析 WorkBuddy 的 mcp.json。运行 geekworm-mail --status 查看路径，先备份，再检查括号、逗号和重复配置项。',
  CLIENT_ENTRY_CONFLICT: '客户端已有不同的 geekworm_mail 配置。运行 geekworm-mail --status 核对路径，确认不再使用旧配置后，在客户端移除旧条目再注册。',
  CLIENT_CONFIG_CHANGED: '操作期间客户端配置发生变化。请关闭客户端和配置文件编辑器，用 geekworm-mail --status 核对现状后再操作。',
  UNSAFE_CLIENT_CONFIG: '客户端配置不是普通的独立文件。请运行 geekworm-mail --status 查看路径，并在客户端手动管理 geekworm_mail。',
  UNSUPPORTED_CODEX_CONFIG: '无法安全修改此格式的 config.toml。请在 Codex 的 MCP 设置中手动管理 geekworm_mail。',
  UNSUPPORTED_CLIENT_CONFIG: '无法在保留其他配置的同时修改此文件。请在客户端手动管理 geekworm_mail。',
  UNSAFE_INSTALL_LOCATION: '无法确认安装目录。请保留程序原文件名，将独立版和轻量版分别解压到不同目录后再操作。',
  PATH_CHECK_FAILED: '无法读取或更新用户 PATH。请检查 Windows 用户环境变量及临时目录写入权限，再用 geekworm-mail --status 核对状态。',
  NO_ACCOUNTS: '尚未配置邮箱。请在程序同目录的 config.ini 中填写 email 和客户端专用密码 password，保存后重新检查。',
  ACCOUNT_NOT_CONFIGURED: '未找到指定邮箱。请核对 config.ini 中的 email 和当前 Windows 用户。',
  NO_LOCAL_APP_DATA: '找不到本地数据目录。请检查 Windows 用户环境变量 LOCALAPPDATA 是否指向有效的绝对路径。',
  CACHE_BUSY: '本地邮件缓存正被占用。请等待其他邮件任务完成后再检查。',
  INCOMPATIBLE_DATABASE: '当前版本无法读取此邮件数据库。请保留数据目录，改用与数据库匹配的程序版本，切勿删除数据库。',
  CREDENTIAL_TARGET_CHANGED: '已保存的密码与当前服务器不匹配。请先核实服务器地址，再重新填写客户端专用密码。',
  MCP_START_FAILED: 'MCP 启动失败。请在安装目录运行 geekworm-mail --check 检查邮箱配置，并核对客户端的启动命令。',
  INVALID_INPUT: '命令参数有误。请运行 geekworm-mail --help 查看用法。',
  LOCAL_OPERATION_FAILED: '本地操作未完成。请检查文件占用、目录写入权限和磁盘空间。若问题持续，请将错误代码提供给管理员。',
  INVALID_INI: '请检查 config.ini 格式、邮箱、服务器、端口和加密方式（ssl 或 starttls）。',
  INI_IMPORT_FAILED: '配置导入失败。请检查目录写权限、文件占用及明文是否已清空。',
  INI_CHANGED: '配置在导入过程中被修改，请确认文件后重试。',
  INI_MISSING: '找不到 config.ini，请从安装包复制完整配置模板到程序目录。',
  INI_SERVERS_REQUIRED: '请补全 [imap] 和 [smtp] 两段，每段必须包含 host、port、security。',
  INI_SERVER_MISMATCH: '服务器设置已变化，请核对地址后重新填写客户端专用密码。',
  SELECT_ACCOUNT: '请在 config.ini 填写要检查的邮箱。',
  CREDENTIAL_UNAVAILABLE: '无法读取本机凭据，请在 config.ini 重新填写客户端专用密码。',
  CREDENTIAL_HELPER_FAILED: 'Windows 凭据组件无法运行。请检查 .NET Framework 4.x、本机临时目录权限和应用控制策略。',
  CREDENTIAL_DECRYPT_FAILED: '凭据解密失败。请确认使用原 Windows 用户和电脑，必要时重新配置专用密码。',
  CREDENTIAL_SAVE_FAILED: '凭据未保存。请检查当前用户的 DPAPI 和数据目录写入权限。',
  LOGIN_FAILED: '登录失败。请确认邮箱已开启对应的收发服务，核对邮箱地址和客户端专用密码或授权码。',
  TLS_FAILED: '无法建立加密连接。请核对系统时间及服务商提供的端口、加密方式和服务器地址。若仍失败，请联系邮箱管理员检查证书。',
  TIMEOUT: '连接超时。请检查网络是否正常，并确认防火墙允许连接配置的邮件端口。',
  CONNECTION_FAILED: '连接失败。请检查网络，并核对 config.ini 中对应的服务器地址和端口。',
}
export function explain(code: string, command?: string) {
  if (code === 'OK') return hints.OK
  const usage: Record<string, string> = {
    '--register': '请指定客户端，例如 geekworm-mail --register codex 或 geekworm-mail --register workbuddy。',
    '--unregister': '请指定客户端，例如 geekworm-mail --unregister codex 或 geekworm-mail --unregister workbuddy。',
    '--uninstall': '请先运行 geekworm-mail --uninstall 查看清单，确认后再加 --confirmed。',
    '--check': '请运行 geekworm-mail --check，邮箱和密码请在 config.ini 中填写。',
    '--status': '请运行 geekworm-mail --status 查看注册状态，无需指定客户端。',
  }
  const help = code === 'INVALID_INPUT' && command ? usage[command] : undefined
  return (help ?? hints[code] ?? '请记录错误代码并联系管理员。') + '（错误代码 ' + code + '）'
}
export async function desktopCheck() {
  console.log('Geekworm Mail  |  邮箱连接检查\n配置文件：' + file)
  try {
    const email = importIni()
    if (email) console.log('config.ini 已无明文密码。')
    console.log('正在检查 IMAP 和 SMTP 登录，不同步邮件，不发信……')
    const out = await check(email)
    console.log(
      '邮箱：' + out.address + '\nIMAP 收件：' + explain(out.imap) + '\nSMTP 发件：' + explain(out.smtp),
    )
    if (!out.complete) process.exitCode = 1
  } catch (e) {
    const code = e instanceof MailError ? e.message : 'LOCAL_OPERATION_FAILED'
    console.log(explain(code))
    if (code !== 'INI_MISSING') console.log('如果 config.ini 中仍有明文密码，请先清空并保存。')
    process.exitCode = 1
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await rl.question('\n按 Enter 键关闭窗口。')
  } finally {
    rl.close()
  }
}
