import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { parse } from 'smol-toml'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { dataDir } from './config.mjs'

mkdirSync('build/runs', { recursive: true })
const home = mkdtempSync(resolve("build/runs/P3 用户's "))
const codex = join(home, 'Codex 测试')
const cfg = join(codex, 'config.toml')
const env = { HOME: home, CODEX_HOME: codex, PATH: '/usr/bin:/bin' }
const pack = join(home, '解压 目录')
const zip = resolve('build/macos/package.zip')
const files = ['INSTALL.md', 'install.command', 'geekworm-mail', 'geekworm-mail.cjs']
const app = join(home, '.local/share/geekworm-mail/geekworm-mail.cjs')
const cmd = join(home, '.local/bin/geekworm-mail')
const data = dataDir(home)
const config = join(data, 'config.json')
function run(file, args, expected = 0, options = {}) {
  const r = spawnSync(file, args, { cwd: home, env, timeout: 15000, encoding: 'utf8', ...options })
  assert.ifError(r.error)
  assert.equal(r.status, expected, r.stderr)
  return r.stdout
}
run('/usr/bin/unzip', ['-q', zip, '-d', pack])
assert.deepEqual(readdirSync(pack).sort(), files.sort())
const install = (args = [], code = 0) => run(join(pack, 'install.command'), args, code,
  { env: { ...env, PATH: dirname(process.execPath) + ':' + env.PATH } })
const cli = (...args) => JSON.parse(run(cmd, [...args, '--json'])).data
const error = (...args) => JSON.parse(run(cmd, [...args, '--json'], 1)).code
install(['--register', 'workbuddy'], 1)
assert(!existsSync(app))
install()
assert(!existsSync(cfg))
assert(!existsSync(data))
assert.equal(cli('--status').clients.codex, 'absent')
assert.equal(cli('--status').processPath, false)
const server = JSON.parse(run(cmd, ['--mcp-config'])).mcpServers.geekworm_mail
assert.deepEqual(server, { command: process.execPath, args: [app, 'mcp'] })
assert.match(run(cmd, ['--help']), /--register codex/)
assert(!run(cmd, ['--help']).includes('workbuddy'))
mkdirSync(codex)
const original = '# keep\n[mcp_servers.other]\ncommand = "other"\n'
const conflict = original + '[mcp_servers.geekworm_mail]\ncommand = "other"\n'
writeFileSync(cfg, conflict)
install(['--register', 'codex'], 3)
assert.equal(cli('--status').clients.codex, 'conflict')
assert.equal(error('--unregister', 'codex'), 'CLIENT_ENTRY_CONFLICT')
assert.equal(readFileSync(cfg, 'utf8'), conflict)
writeFileSync(cfg, 'bad = [')
assert.equal(cli('--status').clients.codex, 'invalid')
assert.equal(error('--register', 'codex'), 'INVALID_CODEX_CONFIG')
assert.equal(readFileSync(cfg, 'utf8'), 'bad = [')
writeFileSync(cfg, original)
install(['--register', 'codex'])
assert.equal(cli('--register','codex').changed, false)
assert.equal(cli('--status').clients.codex, 'registered')
assert.equal(cli('--unregister', 'codex').changed, true)
assert.equal(readFileSync(cfg, 'utf8'), original)
assert.equal(cli('--unregister','codex').changed, false)
assert.equal(cli('--register','codex').changed, true)
const registered = parse(readFileSync(cfg, 'utf8')).mcp_servers.geekworm_mail
assert.deepEqual({ ...registered }, server)
const client = new Client({ name: 'P3', version: '1' })
try {
  await client.connect(new StdioClientTransport({ ...registered, env, cwd: home }))
  const list = await client.listTools()
  assert.deepEqual(list.tools.map(t => t.name).sort(), [
    'mail_accounts','mail_delete','mail_draft','mail_flags','mail_flags_get','mail_folder','mail_get','mail_media','mail_move','mail_search','mail_search_local','mail_send','mail_stats','mail_stats_local','mail_sync','mail_sync_status','mail_thread',
  ])
  assert(!existsSync(data))
  cli('--init')
  const template = JSON.parse(readFileSync(config))
  const account = { ...template.accounts[0], email: 'mac@example.invalid', password: 'synthetic-only',
    imap: { host:'127.0.0.1', port:1, security:'ssl' }, smtp: { host:'127.0.0.1', port:1, security:'ssl' } }
  writeFileSync(config, JSON.stringify({ accounts: [account] }))
  const cliStatus = JSON.parse(run(cmd, ['sync','status'])).data
  const result = await client.callTool({ name: 'mail_sync', arguments: { mode:'status' } })
  assert.deepEqual(JSON.parse(result.content[0].text).data, cliStatus)
  assert.equal(cliStatus.account, account.email)
} finally {
  await client.close()
}
console.log('PASS M01/M03 ZIP, selective registration, conflicts, minimal PATH, seventeen tools and shared CLI/MCP status')

const userFile = join(dirname(app), 'personal.txt')
writeFileSync(userFile, 'keep')
const cred = join(data, 'credentials', readdirSync(join(data, 'credentials')).find(x => x.endsWith('.cred')))
const keep = [config, cred, join(data, 'mail.sqlite'), userFile].map(file => [file, readFileSync(file)])
function intact() {
  for (const [file, bytes] of keep) assert(readFileSync(file).equals(bytes))
}
const source = join(pack, 'geekworm-mail.cjs')
const previous = readFileSync(source)
writeFileSync(source, Buffer.concat([previous, Buffer.from('\n// simulated next build\n')]))
install()
assert(readFileSync(app).equals(readFileSync(source)))
intact()
writeFileSync(source, previous)
install()
assert(readFileSync(app).equals(previous))
intact()
const launcher = readFileSync(cmd)
writeFileSync(cmd, 'personal script')
install([], 1)
assert.equal(readFileSync(cmd, 'utf8'), 'personal script')
assert.equal(JSON.parse(run(process.execPath, [app, '--uninstall', '--json'], 1)).code, 'INSTALL_CONFLICT')
writeFileSync(cmd, launcher)
assert.equal(error('--uninstall','--confirmed'), 'UNINSTALL_PREVIEW_REQUIRED')
const preview = cli('--uninstall')
assert.equal(preview.mode, 'preview')
assert.deepEqual(preview.unregister, [cfg])
assert(existsSync(cmd))
writeFileSync(cfg, '# changed\n' + readFileSync(cfg, 'utf8'))
assert.equal(error('--uninstall','--confirmed'), 'UNINSTALL_PREVIEW_REQUIRED')
assert.equal(cli('--uninstall').mode, 'preview')
assert.equal(cli('--uninstall','--confirmed').mode, 'removed')
assert.equal(readFileSync(cfg, 'utf8'), '# changed\n' + original)
assert(preview.removeFiles.every(file => !existsSync(file)))
intact()
writeFileSync(cmd, 'personal launcher')
install([], 1)
assert.equal(readFileSync(cmd, 'utf8'), 'personal launcher')
assert(!existsSync(app))
console.log('PASS M06 upgrade/rollback simulation, preview binding, uninstall, collision and user data preservation')
