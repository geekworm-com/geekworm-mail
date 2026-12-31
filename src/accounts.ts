import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { file, inspectConfig, loadConfig, testAccount, Row } from './config'
import { Store, sameSource } from './store'
import { join } from 'node:path'
import { address, MailError, Config } from './model'
import { probe, check } from './setup'
import { dataRoot, secretPath } from './local'

export const accountSchema = z
  .object({ action: z.enum(['list', 'status']).default('list'), account: address.optional() })
  .strict()
function summary(rows: Row[], email?: string, scope?: Config[]) {
  const s = scope && !existsSync(join(dataRoot(true), 'mail.sqlite')) ? undefined : new Store(scope)
  try {
    const accounts = rows
      .filter((r) => !email || r.email === email)
      .map((r) => {
        const owner = s?.configured(r.email)
        const matches = !scope || (owner && scope.some((cfg) => sameSource(owner, cfg)))
        return {
          email: r.email,
          name: r.name ?? '',
          default: r.default,
          enabled: r.enabled !== false,
          passwordConfigured: !!owner && !!matches && existsSync(secretPath(owner.id, !!scope)),
        }
      })
    if (email && !accounts.length) throw new MailError('ACCOUNT_NOT_CONFIGURED')
    return { accounts }
  } finally {
    s?.close()
  }
}
export function accounts(input: unknown, readOnly = false) {
  const o = accountSchema.parse(input)
  if (readOnly) {
    const { rows, configs } = existsSync(file) ? inspectConfig() : { rows: [], configs: [] }
    return summary(rows, o.account, configs)
  }
  return summary(existsSync(file) ? loadConfig().rows : [], o.account)
}
export function accountCommand(args: string[]) {
  const [action, ...rest] = args
  if (action === 'presets' && !rest.length)
    return { providers: [...require('../build/providers.json'), { label: '自定义' }] }
  const input = ['test', 'add', 'update', 'set-password'].includes(action)
  if (input && rest.pop() !== '--stdin') throw new MailError('STDIN_REQUIRED')
  const email = rest.length === 2 && rest[0] === '--account' ? address.parse(rest[1]) : undefined
  if (rest.length && !email) throw new MailError('INVALID_INPUT')
  const body = input ? z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(0, 'utf8'))) : {}
  if (body.password !== undefined && typeof body.password !== 'string')
    throw new MailError('INVALID_INPUT')
  if (action === 'test') {
    const password = z.string().min(1).parse(body.password)
    return probe(testAccount(body), password)
  }
  if (action === 'list' || action === 'status') return accounts({ action, account: email })
  if (action === 'add' && !existsSync(file)) {
    dataRoot()
    try {
      writeFileSync(file, '{"accounts":[]}', { flag: 'wx', mode: 0o600 })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
  const { rows, expected } = loadConfig()
  if (action === 'check') {
    if (email && !rows.some((r) => r.email === email)) throw new MailError('ACCOUNT_NOT_CONFIGURED')
    return check(email, !!email)
  }
  const target = action === 'add' ? address.parse(body.email) : address.parse(email)
  const index = rows.findIndex((r) => r.email === target)
  if (action === 'add' ? index >= 0 : index < 0)
    throw new MailError(action === 'add' ? 'DUPLICATE_ACCOUNT' : 'ACCOUNT_NOT_CONFIGURED')
  const r = rows[index]
  switch (action) {
    case 'get': {
      const { password, ...config } = r
      return { enabled: true, ...config }
    }
    case 'add':
    case 'update': {
      if (body.email !== undefined && address.parse(body.email) !== target)
        throw new MailError('INVALID_INPUT')
      if (
        r &&
        !body.password &&
        ['imap', 'smtp'].some((k) => body[k] !== undefined && !isDeepStrictEqual(body[k], r[k]))
      )
        throw new MailError('CREDENTIAL_TARGET_CHANGED')
      if (body.default === true) rows.forEach((x) => (x.default = false))
      rows[index < 0 ? rows.length : index] = { ...r, ...body, email: target } as Row
      break
    }
    case 'remove':
      rows.splice(index, 1)
      break
    case 'disable':
      r.enabled = false
      r.default = false
      break
    case 'enable':
      r.enabled = true
      break
    case 'set-default':
      if (r.enabled === false) throw new MailError('ACCOUNT_DISABLED')
      rows.forEach((x) => (x.default = x === r))
      break
    case 'set-password':
      r.password = z.string().min(1).parse(body.password)
      break
    case 'clear-password': {
      const s = new Store()
      try {
        s.write(() => {
          const owner = s.db.prepare('SELECT id FROM accounts WHERE address=?').get(target)
          if (owner) rmSync(secretPath(String(owner.id)), { force: true })
        })
      } finally {
        s.close()
      }
      return { email: target, passwordConfigured: false }
    }
    default:
      throw new MailError('INVALID_INPUT')
  }
  const saved = loadConfig({ expected, rows })
  return action === 'remove' ? { removed: target } : summary(saved.rows, target)
}
