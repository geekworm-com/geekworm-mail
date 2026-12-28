import { join } from 'node:path'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { address, configuration, MailError } from './model'
import { Store } from './store'
import { saveSecret } from './local'
import { connection } from './imap'
import { smtpTransport } from './send'

const file = join(__dirname, 'config.ini')

function readIni() {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw new MailError('INVALID_INI')
  const raw = readFileSync(file, 'utf8')
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^[#;]/.test(s))
  if (lines.shift()?.toLowerCase() !== '[mail]') throw new MailError('INVALID_INI')
  const values = new Map<string, string>()
  for (const line of lines) {
    const m = /^(email|password)\s*=\s*(.*)$/i.exec(line)
    if (!m || values.has(m[1].toLowerCase()) || /[\0\uFFFD]/.test(line))
      throw new MailError('INVALID_INI')
    values.set(m[1].toLowerCase(), m[2])
  }
  if (values.size !== 2) throw new MailError('INVALID_INI')
  const password = values.get('password')!
  if (!values.get('email') && !password) return
  const email = address.safeParse(values.get('email'))
  if (!email.success) throw new MailError('INVALID_INI')
  return { raw, email: email.data, password }
}

// Only an explicit, nonempty password triggers an import. Serialize competing CLI/MCP starts.
export function importIni() {
  let ini
  try {
    ini = readIni()
  } catch {
    throw new MailError('INVALID_INI')
  }
  if (!ini?.password) return ini?.email
  const s = new Store()
  const tmp = file + '.' + randomUUID()
  try {
    return s.write(() => {
      const current = readIni()
      if (!current?.password) return current?.email
      const { email, password, raw } = current
      const accounts = s.accounts()
      const existing = accounts.find((a) => a.address === email)
      const defaults = configuration.parse([{ address: email, default: true }])[0]
      if (
        existing &&
        (existing.imap.host !== defaults.imap.host ||
          existing.imap.port !== defaults.imap.port ||
          existing.smtp.host !== defaults.smtp.host ||
          existing.smtp.port !== defaults.smtp.port)
      )
        throw new MailError('INI_SERVER_MISMATCH')
      if (!existing?.default)
        s.configure([
          ...accounts.filter((a) => a.address !== email).map((a) => ({ ...a, default: false })),
          { ...(existing ?? defaults), default: true },
        ])
      writeFileSync(tmp, '[mail]\r\nemail = ' + email + '\r\npassword =\r\n', {
        flag: 'wx',
        flush: true,
      })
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
  const err = e as { authenticationFailed?: boolean; code?: string; cause?: { code?: string } }
  const code = err.code || err.cause?.code || ''
  if (err.authenticationFailed || code === 'EAUTH') return 'LOGIN_FAILED'
  if (/CERT|TLS|SELF_SIGNED/.test(code)) return 'TLS_FAILED'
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
  INVALID_INI: '请检查 config.ini 的 UTF-8 编码、[mail]、email 和 password。',
  INI_IMPORT_FAILED: '配置导入失败。请检查目录写权限、文件占用及明文是否已清空。',
  INI_CHANGED: '配置在导入过程中被修改，请确认文件后重试。',
  INI_SERVER_MISMATCH: '已有账号使用自定义服务器，请清空 INI 密码并使用 --credential 设置。',
  SELECT_ACCOUNT: '请在 config.ini 填写要检查的邮箱。',
  CREDENTIAL_UNAVAILABLE: '无法读取本机凭据，请在 config.ini 重新填写客户端专用密码。',
  LOGIN_FAILED: '登录失败，请核对邮箱、客户端专用密码及协议权限。',
  TLS_FAILED: '证书验证失败，请检查系统时间和网络。',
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
    console.log(
      '首次使用请填写同目录 config.ini 中的 email 和 password，保存后再双击。请检查是否残留明文。',
    )
    process.exitCode = 1
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await rl.question('\n按 Enter 键关闭窗口。')
  } finally {
    rl.close()
  }
}
