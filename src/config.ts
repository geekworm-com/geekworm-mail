import { isDeepStrictEqual } from 'node:util'
import {
  chmodSync,
  existsSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { configFile as file } from '@platform/local'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { configuration, MailError } from './model'
import { dataRoot, saveSecret, secretPath } from './local'
import { Store } from './store'

export { file }
const template = require('../build/template.json')
const encode = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
function rawFile(readOnly = false) {
  const st = lstatSync(file, { throwIfNoEntry: false })
  if (!st) throw new MailError('CONFIG_MISSING')
  if (!st.isFile() || st.nlink !== 1 || st.size > 1024 * 1024) throw new MailError('INVALID_CONFIG')
  if (!readOnly && process.platform === 'darwin' && (st.mode & 0o777) !== 0o600) chmodSync(file, 0o600)
  return readFileSync(file, 'utf8')
}
function replace(old: string, data: unknown) {
  const tmp = file + '.' + randomUUID()
  try {
    const string = encode(data)
    if (Buffer.byteLength(string) > 1024 * 1024) throw new MailError('INVALID_CONFIG')
    writeFileSync(tmp, string, { flag: 'wx', flush: true })
    if (rawFile() !== old) throw new MailError('CONFIG_CHANGED')
    renameSync(tmp, file)
    return string
  } finally {
    rmSync(tmp, { force: true })
  }
}
export function init(force = false) {
  if (process.platform === 'darwin') dataRoot()
  if (!existsSync(file)) {
    writeFileSync(file, encode(template), { flag: 'wx' })
    return { file }
  }
  if (!force) throw new MailError('CONFIG_EXISTS')
  const old = rawFile()
  // Never back up a pending plaintext password.
  const { rows } = parse(old)
  if (rows.some((r) => r.password)) throw new MailError('CONFIG_PASSWORD_PENDING')
  const backup = file + '.' + randomUUID() + '.bak'
  writeFileSync(backup, old, { flag: 'wx', flush: true })
  replace(old, template)
  return { file, backup }
}
const row = z
  .object({
    email: z.string().trim().toLowerCase(),
    password: z.string().default(''),
    default: z.boolean().default(false),
  })
  .passthrough()
export type Row = z.output<typeof row>
function validate(data: unknown) {
  const result = z
    .object({ accounts: z.array(row) })
    .strict()
    .safeParse(data)
  if (!result.success) throw new MailError('INVALID_CONFIG')
  const rows = result.data.accounts
  if (rows.some((r) => !r.email && r.password)) throw new MailError('INVALID_CONFIG')
  const active = rows.filter((r) => r.email)
  const input = active.map(({ email, password, enabled, ...fields }) => {
    if (
      'address' in fields ||
      (enabled !== undefined && typeof enabled !== 'boolean') ||
      (enabled === false && fields.default) ||
      !['imap', 'smtp'].every(
        (k) => z.object({ security: z.enum(['ssl', 'starttls']) }).safeParse(fields[k]).success,
      )
    )
      throw new MailError('INVALID_CONFIG')
    return { ...fields, address: email }
  })
  const parsed = configuration.safeParse(input)
  if (input.length && !parsed.success) throw new MailError('INVALID_CONFIG')
  return { rows, active, configs: parsed.data ?? [] }
}
function parse(raw: string) {
  try {
    return validate(JSON.parse(raw.replace(/^\uFEFF/, '')))
  } catch (e) {
    if (e instanceof SyntaxError) {
      const location = e.message.match(/line (\d+) column (\d+)/)
      if (location) throw new MailError('JSON_SYNTAX_' + location[1] + '_' + location[2])
    }
    throw new MailError('INVALID_CONFIG')
  }
}
// Inspect the current file without importing pending passwords or rewriting it.
export function inspectConfig() {
  dataRoot(true)
  const { active, configs } = parse(rawFile(true))
  return { rows: active, configs }
}
export function loadConfig(edit?: { expected: string; rows: Row[] }) {
  const s = new Store()
  const undo: Array<() => void> = []
  try {
    return s.write(() => {
      const raw = rawFile()
      if (edit && edit.expected !== raw) throw new MailError('CONFIG_CHANGED')
      const { rows, active, configs } = edit ? validate({ accounts: edit.rows }) : parse(raw)
      const disabled = new Set(active.filter((r) => r.enabled === false).map((r) => r.email))
      const enabled = s.accounts()
      const same =
        enabled.length === configs.length - disabled.size &&
        configs.every((a) => {
          if (!disabled.has(a.address))
            return isDeepStrictEqual(
              a,
              enabled.find((x) => x.address === a.address),
            )
          const saved = s.configured(a.address)
          return (
            saved &&
            !saved.active &&
            isDeepStrictEqual(a, {
              ...JSON.parse(saved.settings),
              address: a.address,
              name: saved.name,
              default: false,
            })
          )
        })
      if (!same) s.configure(configs, disabled)
      const pending = active.filter((a) => a.password)
      for (const r of pending) {
        const owner = s.configured(r.email)
        if (!owner) throw new MailError('ACCOUNT_NOT_CONFIGURED')
        const path = secretPath(owner.id)
        const before = existsSync(path) ? readFileSync(path) : null
        const password = Buffer.from(r.password)
        try {
          saveSecret(owner, password)
        } finally {
          password.fill(0)
        }
        undo.push(() => (before ? writeFileSync(path, before) : rmSync(path, { force: true })))
        r.password = ''
      }
      const expected = edit || pending.length ? replace(raw, { accounts: rows }) : raw
      return { expected, rows: active }
    })
  } catch (e) {
    for (const revert of undo.reverse()) revert()
    throw e
  } finally {
    s.close()
  }
}
export function testAccount(input: unknown) {
  const { configs, active } = validate({ accounts: [input] })
  if (!configs.length) throw new MailError('INVALID_CONFIG')
  const cfg = configs[0]
  const db = active[0].password ? undefined : new Store()
  try {
    const owner = active[0].password
      ? {
          address: cfg.address,
          id: '',
          db_id: '',
          is_default: 0,
          list_state: '',
          sync_state: '',
          settings: '',
        }
      : db!.configured(cfg.address)
    if (!owner) throw new MailError('ACCOUNT_NOT_CONFIGURED')
    return { ...owner, settings: JSON.stringify(cfg) }
  } finally {
    db?.close()
  }
}
