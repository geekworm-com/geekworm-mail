import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync, symlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
const mac = process.platform === 'darwin'
const app = resolve('build', mac ? 'macos' : '', 'geekworm-mail.cjs')
mkdirSync('build/runs', { recursive: true })
const root = mkdtempSync(resolve('build/runs/web-'))
const env = { ...process.env, HOME: root, LOCALAPPDATA: root }
const a = join(root, '用户 A'),
  b = join(root, '用户 B')
const email = 'support@example.invalid',
  password = randomUUID()
const server = { host: '127.0.0.1', port: 1, security: 'ssl' }
const account = { email, password, default: true, imap: server, smtp: server }
function run(dir, args, body) {
  const r = spawnSync(
    process.execPath,
    [app, '--data-dir', dir, ...args, ...(body ? ['--stdin'] : [])],
    { input: JSON.stringify(body), env, encoding: 'utf8', timeout: 15000 },
  )
  assert(!r.error)
  assert(!(r.stdout + r.stderr).includes(password))
  const out = JSON.parse(r.stdout)
  assert.equal(r.status, out.status === 'ok' ? 0 : 1)
  return out
}
const ok = (...args) => {
  const o = run(...args)
  assert.equal(o.status, 'ok', JSON.stringify(o))
  return o.data
}
assert.equal(run('relative', ['capabilities']).code, 'INVALID_DATA_DIRECTORY')
assert.equal(ok(a, ['capabilities']).tools.length, 13)
assert.equal(ok(a, ['account', 'presets']).providers.length, 6)
assert.deepEqual(ok(a, ['account', 'list']).accounts, [])
assert.equal(run(a, ['account', 'test'], account).status, 'partial')
assert(!existsSync(join(a, 'config.json')))
const generated = JSON.parse(
  spawnSync(process.execPath, [app, '--data-dir', a, '--mcp-config'], { env, encoding: 'utf8' }).stdout,
).mcpServers.geekworm_mail
assert.deepEqual(generated.args, [app, '--data-dir', a, 'mcp'])
const client = new Client({ name: 'test', version: '1' })
await client.connect(new StdioClientTransport({ ...generated, env }))
const call = async (name, args = {}) => {
  const result = await client.callTool({ name: 'mail_' + name, arguments: args })
  return result.isError ? { status: 'error' } : JSON.parse(result.content[0].text)
}
try {
  assert.deepEqual((await call('accounts')).data.accounts, [])
  for (const dir of [a, b])
    assert.equal(ok(dir, ['account', 'add'], account).accounts[0].passwordConfigured, true)
  assert(!readFileSync(join(a, 'config.json'), 'utf8').includes(password))
  assert.equal(run(a, ['account', 'add'], account).code, 'DUPLICATE_ACCOUNT')
  const acct = (action) => ['account', action, '--account', email]
  ok(a, acct('update'), { name: '售后' })
  assert.equal(ok(a, acct('get')).name, '售后')
  assert(!Object.hasOwn(ok(a, acct('get')), 'password'))
  assert.notEqual(ok(b, acct('get')).name, '售后')
  assert.equal((await call('accounts')).data.accounts[0].name, '售后')
  assert.equal((await call('accounts', { action: 'remove' })).status, 'error')
  assert.equal(run(a, acct('check')).status, 'partial')
  const preview = (await call('send', { to: [email], subject: 'mock', body: 'sample' })).data
  assert.equal(run(b, ['send', '--submit', preview.previewId, '--confirmed']).status, 'error')
  ok(a, acct('disable'))
  assert.equal((await call('sync', { mode: 'status' })).status, 'error')
  assert.equal(ok(b, ['sync', 'status']).account, email)
  assert.equal(ok(a, acct('clear-password')).passwordConfigured, false)
  assert.equal(ok(a, acct('set-password'), { password }).accounts[0].passwordConfigured, true)
  assert.equal(ok(a, acct('update'), { name: '已暂停' }).accounts[0].enabled, false)
  const checked = run(a, acct('check'))
  assert.equal(checked.status, 'partial')
  assert.equal(checked.data.imap, 'CONNECTION_FAILED')
  assert.equal(checked.data.smtp, 'CONNECTION_FAILED')
  assert.equal(
    run(a, ['account', 'test'], { ...account, default: false, enabled: false }).status,
    'partial',
  )
  assert.equal((await call('search')).status, 'error')
  assert.equal(ok(a, acct('get')).enabled, false)
  ok(a, acct('enable'))
  ok(a, acct('set-default'))
  assert.equal(ok(a, acct('clear-password')).passwordConfigured, false)
  assert.equal(ok(a, acct('set-password'), { password }).accounts[0].passwordConfigured, true)
  assert.equal(ok(a, ['doctor']).checks.accounts[0].passwordConfigured, true)
  assert.equal(run(a, ['doctor', '--online']).status, 'partial')
  assert.equal(run(a, ['stats', '--today']).data.total, 0)
  assert.equal(ok(a, ['cache', 'verify']).complete, true)
  ok(a, ['cache', 'rebuild-index'])
  const plan = ok(a, ['cache', 'clean-eml'])
  assert.equal(
    run(a, ['cache', 'clean-attachments', '--submit', plan.previewId, '--confirmed']).status,
    'error',
  )
  assert.equal(ok(a, ['cache', 'clean-eml', '--submit', plan.previewId, '--confirmed']).deleted, 0)
  assert.equal(run(a, ['cache', 'clean-eml', '--submit', plan.previewId, '--confirmed']).status, 'error')
  assert.equal(run(a, ['send', '--draft', preview.previewId, '--confirmed']).status, 'error')
  assert.equal(
    (await call('send', { mode: 'draft', previewId: preview.previewId, confirmed: true })).status,
    'error',
  )
  const db = new DatabaseSync(join(b, 'mail.sqlite'))
  db.exec('ALTER TABLE messages DROP COLUMN labels')
  db.close()
  ok(b, ['search'])
  ok(a, acct('remove'))
  assert.equal((await call('accounts')).data.accounts.length, 0)
  assert.equal(ok(b, ['account', 'list']).accounts.length, 1)
  if (mac) {
    const link = join(root, 'link')
    symlinkSync(b, link)
    assert.equal(run(link, ['account', 'list']).code, 'INVALID_DATA_DIRECTORY')
  }
  console.log(
    'PASS 0.12 account lifecycle, private pipes, two isolated roots, live MCP, diagnostics, cache confirmation and schema upgrade',
  )
} finally {
  await client.close()
}
