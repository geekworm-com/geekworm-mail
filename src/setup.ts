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

export const hints: Record<string, string> = {
  OK: '登录成功',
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
  LOGIN_FAILED: '登录失败，请核对邮箱、客户端专用密码及协议权限。',
  TLS_FAILED: 'TLS 连接失败，请核对加密方式、端口、证书和系统时间。',
  TIMEOUT: '连接超时，请检查网络。',
  CONNECTION_FAILED: '连接失败，请检查网络、邮箱服务和协议权限。',
}
export async function desktopCheck() {
  console.log('Geekworm Mail  |  邮箱连接检查\n配置文件：' + file)
  try {
    const email = importIni()
    if (email) console.log('config.ini 已无明文密码。')
    console.log('正在检查 IMAP 和 SMTP 登录，不同步邮件，不发信……')
    const out = await check(email)
    console.log(
      '邮箱：' + out.address + '\nIMAP 收件：' + hints[out.imap] + '\nSMTP 发件：' + hints[out.smtp],
    )
    if (!out.complete) process.exitCode = 1
  } catch (e) {
    const code = e instanceof MailError ? e.message : 'LOCAL_OPERATION_FAILED'
    console.log(hints[code] ?? '请检查邮箱配置和客户端专用密码。错误码：' + code)
    if (code === 'CREDENTIAL_HELPER_FAILED' || code === 'CREDENTIAL_SAVE_FAILED')
      console.log('请立即检查 config.ini 并清空残留的明文密码，排除故障后再试。')
    else console.log('首次使用请填写同目录 config.ini 中的 email 和 password，保存后再双击。请检查是否残留明文。')
    process.exitCode = 1
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await rl.question('\n按 Enter 键关闭窗口。')
  } finally {
    rl.close()
  }
}
