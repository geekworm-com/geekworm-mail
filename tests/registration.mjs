import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

mkdirSync('build/runs', { recursive: true })
const setupTest = mkdtempSync(resolve('build/runs/安装测试 '))
const harness = join(setupTest, 'installer-test.exe')
execFileSync(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  ['/nologo', '/codepage:65001', '/platform:x64', '/main:InstallerTests', '/out:' + harness,
    resolve('packaging/Install.cs'), resolve('tests/Installer.cs')], { stdio: 'inherit' })
execFileSync(harness, [setupTest], { stdio: 'inherit', windowsHide: true })
for (const lite of [false, true]) {
  const home = mkdtempSync(resolve('build/runs/注册 测试 '))
  const dir = join(home, 'Mail App')
  const codex = join(home, 'codex-alt')
  const wb = join(home, '.workbuddy')
  for (const path of [dir, codex, wb]) mkdirSync(path)
  const env = { ...process.env, USERPROFILE: home, HOME: home, CODEX_HOME: codex, LOCALAPPDATA: home }
  const file = lite ? 'geekworm-mail.cjs' : 'geekworm-mail.exe'
  const target = join(dir, file)
  for (const item of [file, file + '.sha256', 'install.exe']) copyFileSync(join('build', item), join(dir, item))
  if (lite) copyFileSync('packaging/lite/geekworm-mail.cmd', join(dir, 'geekworm-mail.cmd'))
  function plain(...args) {
    const out = spawnSync(lite ? process.execPath : target, lite ? [target, ...args] : args,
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
  function checkInstall(path) {
    const isolated = Object.fromEntries(Object.entries(env).filter(([k]) => k.toUpperCase() !== 'PATH'))
    return spawnSync(installer, ['--check'], { env: { ...isolated, PATH: path }, windowsHide: true }).status
  }
  assert.equal(checkInstall(home), lite ? 1 : 0)
  copyFileSync(installer, join(home, 'node.exe'))
  assert.equal(checkInstall(home), lite ? 1 : 0)
  assert.equal(checkInstall(resolve(process.execPath, '..')), 0)
  function run(...args) {
    args.push('--json')
    const out = spawnSync(lite ? process.execPath : target, lite ? [target, ...args] : args,
      { env, cwd: home, windowsHide: true, encoding: 'utf8', timeout: 15000 })
    assert.ifError(out.error)
    assert(!out.stdout.includes('private-placeholder'))
    const json = JSON.parse(out.stdout)
    assert.equal(out.status, json.status === 'ok' ? 0 : 1)
    return json.data ?? json.code
  }
  function failure(pattern, ...args) {
    const out = spawnSync(lite ? process.execPath : target, lite ? [target, ...args] : args,
      { env, cwd: home, windowsHide: true, encoding: 'utf8', timeout: 15000 })
    assert.equal(out.status, 1)
    assert.equal(out.stdout, '')
    assert.match(out.stderr, pattern)
    assert(!out.stderr.includes('private-placeholder'))
    return out.stderr
  }
  failure(/config.ini.*INI_MISSING/, '--check')
  failure(/--register codex.*INVALID_INPUT/, '--register')
  copyFileSync('packaging/config.ini', join(dir, 'config.ini'))
  failure(/尚未配置邮箱.*NO_ACCOUNTS/, '--check')
  if (!lite) {
    const active = spawn(target, ['mcp'], { env, cwd: home, windowsHide: true })
    const closed = once(active, 'close')
    try {
      await once(active, 'spawn')
      assert.equal(run('--uninstall','--confirmed'), 'EXE_BUSY')
      const message = failure(/Codex、WorkBuddy.*EXE_BUSY/, '--uninstall', '--confirmed')
      assert.match(message, /卸载失败/)
      assert(existsSync(target))
      console.log(message.trim())
    } finally {
      active.stdin.end()
      await closed
    }
  }
  const cfg = join(codex, 'config.toml'), json = join(wb, 'mcp.json')
  const read = path => readFileSync(path, 'utf8')
  const old = "# keep\n[mcp_servers.other]\ncommand = 'private-placeholder'\n"
  writeFileSync(cfg, old)
  writeFileSync(json, '{"mcpServers":{"other":{"command":"private-placeholder"}},"keep":true}')
  writeFileSync(join(dir, 'config.ini'), 'private-placeholder')
  const check = run('--status')
  assert.deepEqual(check.paths, {codex:cfg,workbuddy:json})
  assert.equal(check.userPath, false)
  for (const key of ['codex','workbuddy']) {
    assert.equal(run('--register',key).changed, true)
    assert.equal(run('--register',key).changed, false)
  }
  assert.deepEqual(run('--status').clients, {codex:'registered',workbuddy:'registered'})
  assert.equal(JSON.parse(read(json)).mcpServers.geekworm_mail.command, lite ? process.execPath : target)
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
  assert.equal(removed.mode,lite?'removed':'removal_scheduled',JSON.stringify(removed))
  for(let i=0;i<60 && existsSync(target);i++) await delay(100)
  assert(!existsSync(target))
  assert(!existsSync(join(dir,'install.exe')))
  assert(!existsSync(join(dir,'geekworm-mail.cmd')))
  assert.equal(read(join(dir,'config.ini')),'private-placeholder')
  assert(!read(cfg).includes('geekworm_mail') && read(cfg).includes('trusted'))
  assert.deepEqual(JSON.parse(read(json)),{mcpServers:{other:{command:'private-placeholder'}},keep:true})
  console.log('PASS registration, conflicts, status and isolated uninstall', file)
}
