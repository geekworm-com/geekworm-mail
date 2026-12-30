import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildSync } from 'esbuild'
import { dataDir } from './config.mjs'

assert.equal(process.platform, 'darwin')
mkdirSync('build/runs', { recursive: true })
const home = mkdtempSync(resolve('build/runs/Mac 测试 '))
process.env.HOME = home
process.umask(0o077)
const root = dataDir(home)
const app = resolve('build/macos/geekworm-mail.cjs')
const env = { HOME: home, PATH: '/usr/bin:/bin' }
const config = join(root, 'config.json')
const secrets = [randomUUID(), randomUUID()]
const credentials = join(root, 'credentials')
function checkOutput(output) {
  for (const value of secrets) assert(!output.includes(value))
  for (const file of readdirSync(credentials).filter(f => f.endsWith('.cred')))
    assert(!output.includes(readFileSync(join(credentials, file), 'utf8')))
}
function cli(...args) {
  const r = spawnSync(process.execPath, [app, ...args], { env, cwd: home, encoding: 'utf8', timeout: 10000 })
  assert(!r.error)
  checkOutput(r.stdout + r.stderr)
  const result = JSON.parse(r.stdout)
  assert.equal(r.status, result.status === 'ok' ? 0 : 1)
  return result
}
const mode = path => statSync(path).mode & 0o777
assert.equal(cli('--init', '--json').data.file, config)
const template = JSON.parse(readFileSync(config))
assert.equal(template.accounts.length, 2)
assert.notEqual(template.accounts[0].imap.host, template.accounts[1].imap.host)
assert.equal(mode(root), 0o700)
assert.equal(mode(credentials), 0o700)
assert.equal(mode(config), 0o600)
const accounts = template.accounts.map((row, i) => ({
  ...row, email: 'test' + i + '@example.invalid',
  imap: { host: '127.0.0.1', port: 1, security: 'ssl' },
  smtp: { host: '127.0.0.1', port: 1, security: 'ssl' },
}))
writeFileSync(config, JSON.stringify({ accounts }))
assert.equal(cli('--init', '--json').code, 'CONFIG_EXISTS')
assert.deepEqual(JSON.parse(readFileSync(config)), { accounts })
assert.equal(cli('--credential', accounts[0].email, 'set').code, 'INTERACTIVE_ONLY')
chmodSync(config, 0o644)
assert.equal(cli('--accounts').data.length, 2)
assert.equal(mode(config), 0o600)
assert.equal(mode(join(root, 'mail.sqlite')), 0o600)
console.log('PASS M01 macOS CJS, custom cwd, two-provider template, protected init and private files')

buildSync({ entryPoints: ['src/store.ts','src/local.ts','src/macos/local.ts'],
  outdir: 'build/mac-test', outbase: 'src', bundle: true, platform: 'node', tsconfig: 'tsconfig.macos.json' })
const { Store } = (await import('../build/mac-test/store.js')).default
const { readSecret, secretPath } = (await import('../build/mac-test/local.js')).default
const { protectPreview, unprotectPreview } = (await import('../build/mac-test/macos/local.js')).default
const store = new Store()
const owners = accounts.map(a => store.account(a.email))
store.close()
async function setInTerminal(email, value) {
  const child = spawn('/bin/sh', ['-c', 'cat | /usr/bin/script -q /dev/null "$@"', 'sh', process.execPath, app, '--credential', email, 'set'],
    { env, cwd: home, timeout: 10000 })
  let output = '', sent = false
  child.stdout.on('data', chunk => {
    output += chunk
    if (output.includes('"status":')) child.stdin.end()
    if (!sent && output.includes('Esc to cancel')) {
      sent = true
      child.stdin.write(value + '\r')
    }
  })
  child.stderr.on('data', chunk => { output += chunk })
  const [code] = await once(child, 'close')
  checkOutput(output)
  assert.equal(code, 0, output.match(/"code":"[A-Z_]+"/g)?.join() || 'terminal input failed ' + sent)
  assert(sent && output.includes('"stored":true'))
}
for (const [i, owner] of owners.entries()) {
  await setInTerminal(owner.address, secrets[i])
  assert.equal(mode(secretPath(owner.id)), 0o600)
  assert(readSecret(owner).equals(Buffer.from(secrets[i])))
}
assert.throws(() => readSecret({ ...owners[0], id: owners[1].id }), /CREDENTIAL_TARGET_CHANGED/)
assert.equal(cli('--credential', owners[0].address, 'clear').data.stored, false)
assert.throws(() => readSecret(owners[0]), /CREDENTIAL_UNAVAILABLE/)
assert(readSecret(owners[1]).equals(Buffer.from(secrets[1])))
assert.equal(cli('--credential', owners[1].address, 'clear').data.stored, false)
assert.throws(() => readSecret(owners[1]), /CREDENTIAL_UNAVAILABLE/)
checkOutput(readFileSync(config, 'utf8'))
console.log('PASS M02 hidden terminal entry, independent credentials, binding, clear and output checks')

const draft = join(home, 'draft.json')
writeFileSync(draft, JSON.stringify({ to: ['test@example.invalid'], subject: 'mock', body: 'synthetic body' }))
const preview = () => cli('send', '--json', draft).data.previewId
const submit = id => cli('send', '--submit', id, '--confirmed')
const path = id => join(root, 'tmp', 'preview-' + id)
const id = preview(), other = preview()
const altered = { ...accounts[0], cc: ['extra@example.invalid'] }
writeFileSync(config, JSON.stringify({ accounts: [altered, accounts[1]] }))
assert.equal(submit(id).code, 'PREVIEW_CHANGED')
writeFileSync(config, JSON.stringify({ accounts }))
assert.equal(mode(path(id)), 0o600)
assert.equal(mode(join(credentials, 'preview.key')), 0o600)
const encrypted = readFileSync(path(id))
assert(!encrypted.includes('synthetic body'))
const saved = JSON.parse(unprotectPreview(encrypted))
encrypted[15] ^= 1
writeFileSync(path(id), encrypted)
assert.equal(submit(id).code, 'INVALID_PREVIEW')
writeFileSync(path(id), readFileSync(path(other)))
assert.equal(submit(id).code, 'PREVIEW_EXPIRED')
saved.expires = Date.now() - 1
writeFileSync(path(id), protectPreview(Buffer.from(JSON.stringify(saved))))
assert.equal(submit(id).code, 'PREVIEW_EXPIRED')
const backup = cli('--init', '--force', '--json').data.backup
assert.equal(mode(backup), 0o600)
assert.deepEqual(JSON.parse(readFileSync(backup)), { accounts })
console.log('PASS M05 encrypted preview, tampering, substitution and expiry')
