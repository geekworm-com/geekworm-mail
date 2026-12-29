import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

mkdirSync('build/runs', { recursive: true })
const setupTest = mkdtempSync(resolve('build/runs/安装测试 '))
const harness = join(setupTest, 'installer-test.exe')
execFileSync(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  ['/nologo', '/codepage:65001', '/platform:x64', '/resource:build/template.json,template','/resource:packaging/runtime.cjs,probe','/reference:System.Web.Extensions.dll','/main:InstallerTests', '/out:' + harness,
    resolve('packaging/Install.cs'), resolve('tests/Installer.cs')], { stdio: 'inherit' })
execFileSync(harness, [setupTest], { stdio: 'inherit', windowsHide: true })
{
  const home = mkdtempSync(resolve('build/runs/注册 测试 '))
  const dir = join(home, 'Mail App')
  const codex = join(home, 'codex-alt')
  const wb = join(home, '.workbuddy')
  for (const path of [dir, codex, wb]) mkdirSync(path)
  const env = { ...process.env, USERPROFILE: home, HOME: home, CODEX_HOME: codex, LOCALAPPDATA: home }
  const file = 'geekworm-mail.cjs'
  const target = join(dir, file)
  for (const item of [file, file + '.sha256', 'install.exe']) copyFileSync(join('build', item), join(dir, item))
  copyFileSync('packaging/geekworm-mail.cmd', join(dir, 'geekworm-mail.cmd'))
  const launched = execFileSync(process.env.ComSpec, ['/d','/c','geekworm-mail.cmd --version --json'],
    { cwd:dir, env, windowsHide:true, timeout:15000 })
  assert.equal(JSON.parse(launched).data.version, JSON.parse(readFileSync('package.json')).version)
  function plain(...args) {
    const out = spawnSync(process.execPath,[target, ...args],
      { env, cwd: home, windowsHide: true, encoding: 'utf8', timeout: 15000 })
    assert.equal(out.status, 0, out.stderr)
    return out.stdout
  }
  assert.match(plain('--version'), /^Geekworm Mail v\d+\.\d+\.\d+\s*$/)
  assert.match(plain('--help'), /邮件操作[\s\S]+MCP 管理/)
  assert.match(plain('search','--help'), /--latest/)
  assert.match(plain('--status'), /用户 PATH/)
  assert.match(plain('--uninstall','--help'), /--confirmed/)
  const installer = join(dir, 'install.exe')
  for (const args of [['--register', 'codex'], ['--silent', '--dir'], ['--silent', '--register', 'other'],
    ['--silent', '--register', 'codex', '--register', 'workbuddy']]) {
    assert.equal(spawnSync(installer, args, { env, windowsHide: true, timeout: 5000 }).status, 2)
  }
  copyFileSync(installer,join(home,'node.exe'))
  const preflight=JSON.parse(execFileSync(installer,['--check','--json'],{env:{...env,Path:undefined,PATH:home+';'+resolve(process.execPath,'..')},windowsHide:true}))
  assert.equal(preflight.status,'ok')
  assert.equal(preflight.node.architecture,'x64')
  assert(preflight.node.sqlite && preflight.node.fts5)
  assert.equal(preflight.node.version,process.versions.node)
  assert.equal(execFileSync(installer,['--check'],{env,windowsHide:true}).toString().includes('FTS5'),true)
  function run(...args) {
    args.push('--json')
    const out = spawnSync(process.execPath,[target, ...args],
      { env, cwd: home, windowsHide: true, encoding: 'utf8', timeout: 15000 })
    assert.ifError(out.error)
    assert(!out.stdout.includes('private-placeholder'))
    const json = JSON.parse(out.stdout)
    assert.equal(out.status, json.status === 'ok' ? 0 : 1)
    return json.data ?? json.code
  }
  function failure(pattern, ...args) {
    const out = spawnSync(process.execPath,[target, ...args],
      { env, cwd: home, windowsHide: true, encoding: 'utf8', timeout: 15000 })
    assert.equal(out.status, 1)
    assert.equal(out.stdout, '')
    assert.match(out.stderr, pattern)
    assert(!out.stderr.includes('private-placeholder'))
    return out.stderr
  }
  failure(/config.json.*CONFIG_MISSING/, '--check')
  failure(/--register codex.*INVALID_INPUT/, '--register')
  plain('--init')
  failure(/CONFIG_EXISTS/, '--init')
  const created = JSON.parse(plain('--init','--force','--json')).data
  assert.equal(readFileSync(created.backup,'utf8'),readFileSync(created.file,'utf8'))
  assert.equal(JSON.parse(readFileSync(created.file,'utf8')).accounts.length,2)
  failure(/尚未配置邮箱.*NO_ACCOUNTS/, '--check')
  const cfg = join(codex, 'config.toml'), json = join(wb, 'mcp.json')
  const read = path => readFileSync(path, 'utf8')
  const destination = dir + ' target'
  const setupEnv = Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== 'PATH'))
  setupEnv.PATH = resolve(process.execPath, '..') + ';' + process.env.PATH
  const silent = (...args) => spawnSync(harness, [dir, '--silent', '--dir', destination, ...args],
    { env: setupEnv, cwd: home, windowsHide: true, timeout: 30000, encoding: 'utf8' })
  copyFileSync('packaging/INSTALL.md', join(dir, 'INSTALL.md'))
  const installed = silent()
  assert.equal(installed.status, 0, installed.stderr)
  assert(!existsSync(cfg) && !existsSync(json))
  assert.equal(read(join(destination, 'INSTALL.md')), read('packaging/INSTALL.md'))
  writeFileSync(join(destination, 'config.json'), 'private-placeholder')
  for (const name of ['codex', 'workbuddy']) {
    const result = silent('--register', name)
    assert.equal(result.status, 0, result.stderr)
    assert(!result.stdout.includes('private-placeholder'))
    if (name === 'codex') assert(!existsSync(json))
  }
  assert(read(cfg).includes(JSON.stringify(join(destination,file))))
  const entry = JSON.parse(read(json)).mcpServers.geekworm_mail
  assert.deepEqual(entry.args, [join(destination,file), 'mcp'])
  assert.equal(entry.command, process.execPath)
  const previous = read(cfg)
  assert.equal(silent('--register','codex').status, 0)
  assert.equal(read(cfg),previous)
  const conflict = '{"mcpServers":{"geekworm_mail":{"command":"other"}}}'
  writeFileSync(json, conflict)
  assert.equal(silent('--register','workbuddy').status, 3)
  assert.equal(read(json),conflict)
  assert.equal(read(join(destination, 'config.json')), 'private-placeholder')
  console.log('PASS silent install and both client registrations', file)
  const old = "# keep\n[mcp_servers.other]\ncommand = 'private-placeholder'\n"
  writeFileSync(cfg, old)
  writeFileSync(json, '{"mcpServers":{"other":{"command":"private-placeholder"}},"keep":true}')
  writeFileSync(join(dir, 'config.json'), 'private-placeholder')
  const check = run('--status')
  assert.deepEqual(check.paths, {codex:cfg,workbuddy:json})
  assert.equal(check.userPath, false)
  for (const key of ['codex','workbuddy']) {
    assert.equal(run('--register',key).changed, true)
    assert.equal(run('--register',key).changed, false)
  }
  assert.deepEqual(run('--status').clients, {codex:'registered',workbuddy:'registered'})
  assert.equal(JSON.parse(read(json)).mcpServers.geekworm_mail.command, process.execPath)
  writeFileSync(cfg,read(cfg)+"[projects.'example']\ntrust_level = 'trusted'\n")
  assert.equal(run('--unregister','codex').changed,true)
  assert.equal(run('--unregister','codex').changed,false)
  assert.equal(run('--status').clients.workbuddy,'registered')
  assert(read(cfg).startsWith(old) && read(cfg).includes('trusted'))
  const good = read(json)
  writeFileSync(json, '{broken')
  assert.equal(run('--register','workbuddy'),'INVALID_WORKBUDDY_CONFIG')
  failure(/mcp.json.*INVALID_WORKBUDDY_CONFIG/, '--register', 'workbuddy')
  assert.equal(read(json),'{broken')
  writeFileSync(json,'{"mcpServers":{"geekworm_mail":{"command":"other"}}}')
  assert.equal(run('--unregister','workbuddy'),'CLIENT_ENTRY_CONFLICT')
  assert.equal(run('--register','workbuddy'),'CLIENT_ENTRY_CONFLICT')
  failure(/--status.*CLIENT_ENTRY_CONFLICT/, '--register', 'workbuddy')
  writeFileSync(json, good)
  assert.equal(run('--register','codex').changed,true)
  const preview = run('--uninstall')
  assert.equal(preview.mode,'preview',JSON.stringify(preview))
  assert.equal(read(json),good)
  assert(existsSync(target))
  const removed = run('--uninstall','--confirmed')
  assert.equal(removed.mode,'removed',JSON.stringify(removed))
  for(let i=0;i<60 && existsSync(target);i++) await delay(100)
  assert(!existsSync(target))
  assert(!existsSync(join(dir,'install.exe')))
  assert(!existsSync(join(dir,'geekworm-mail.cmd')))
  assert.equal(read(join(dir,'config.json')),'private-placeholder')
  assert(!read(cfg).includes('geekworm_mail') && read(cfg).includes('trusted'))
  assert.deepEqual(JSON.parse(read(json)),{mcpServers:{other:{command:'private-placeholder'}},keep:true})
  console.log('PASS registration, conflicts, status and isolated uninstall', file)
}
