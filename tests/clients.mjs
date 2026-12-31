import {config} from './config.mjs'
import {copyFileSync} from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
mkdirSync('build/runs', { recursive: true })
const home = mkdtempSync(resolve('build/runs/P6 客户端 '))
const exe=join(home,'geekworm-mail.cjs')
copyFileSync('build/geekworm-mail.cjs',exe)
const env = {
  ...process.env,
  CODEX_HOME: home,
  USERPROFILE: home,
  HOME: home,
  LOCALAPPDATA: home,
  APPDATA: home,
}
const opts = { cwd: home, env, windowsHide: true }
const account = 'trial@example.invalid'
config(home,[{address:account,imap:{host:'127.0.0.1',port:1},smtp:{host:'127.0.0.1',port:1}}])
const doc = join(home, '产品 资料.pdf'),
  img = join(home, '粘贴 截图.png')
const { pdf, png } = await import('./samples.mjs')
writeFileSync(doc, pdf())
writeFileSync(img, png)
const expected = ['accounts', 'delete', 'draft', 'flags', 'flags_get', 'folder', 'get', 'media', 'move', 'search', 'search_local', 'send', 'stats', 'stats_local', 'sync', 'sync_status', 'thread'].map((n) => 'mail_' + n)
if (process.argv.includes('--workbuddy')) {
  const wb = 'C:/Program Files/WorkBuddy/resources/app.asar.unpacked/cli/dist/codebuddy-lite-wb.mjs'
  const cli = (...args) =>
    execFileSync(process.execPath, [wb, 'mcp', ...args], {
      ...opts,
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  execFileSync(process.execPath, [exe,'--register', 'workbuddy'], opts)
  // WorkBuddy desktop uses .workbuddy/mcp.json. Its bundled CodeBuddy CLI has its own registry.
  const wbConfig = JSON.parse(readFileSync(join(home, '.workbuddy', 'mcp.json'), 'utf8'))
  const server = wbConfig.mcpServers.geekworm_mail
  cli('add', '-s', 'local', 'geekworm_mail', '--', server.command, ...server.args)
  const direct = cli('list')
  assert.match(direct, /geekworm_mail/)
  console.log(
    direct
      .split('\n')
      .filter((x) => x.includes('geekworm_mail'))
      .join('\n'),
  )
  cli('add', '-s', 'local', 'trace_mail', '--', process.execPath, resolve('tests/monitor.cjs'), exe)
  cli('list')
  const trace = readFileSync(join(home, 'methods.txt'), 'utf8').split(/\r?\n/)
  assert(
    trace.includes('tools/list') &&
      trace.some((line) => line.split(',').sort().join() === expected.join()),
  )
  console.log('PASS WorkBuddy bundled CLI seventeen tool discovery')
}
if (process.argv.includes('--codex')) {
  execFileSync(process.execPath, [exe,'--register', 'codex'], opts)
  const child = spawn('codex.exe', ['app-server'], opts)
  child.stderr.resume()
  const send = (id, method, params) => child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
  let ok = false,
    threadId
  const timer = setTimeout(() => child.kill(), 30000)
  try {
    send(1, 'initialize', {
      clientInfo: { name: 'p6', version: '1' },
      capabilities: { experimentalApi: true },
    })
    for await (const line of createInterface({ input: child.stdout })) {
      const m = JSON.parse(line)
      if (m.error) throw Error(m.error.message)
      if (m.id === 1) {
        send(undefined, 'initialized', {})
        send(2, 'mcpServerStatus/list', {})
      }
      if (m.id === 2) {
        const srv = m.result.data.find((x) => x.name === 'geekworm_mail')
        if (!srv || !Object.keys(srv.tools).length) {
          await new Promise((r) => setTimeout(r, 400))
          send(2, 'mcpServerStatus/list', {})
          continue
        }
        assert.deepEqual(Object.keys(srv.tools).sort(), expected)
        console.log('PASS Codex app-server seventeen tool discovery')
        send(3, 'thread/start', { ephemeral: true, cwd: home })
      }
      if (m.id === 3) threadId = m.result.thread.id
      if (m.id === 3)
        send(4, 'mcpServer/tool/call', {
          threadId: m.result.thread.id,
          server: 'geekworm_mail',
          tool: 'mail_search',
          arguments: { account, query: 'X1202' },
        })
      if (m.id === 4) {
        const out = JSON.parse(m.result.content[0].text)
        assert.equal(out.status, 'ok', out.code)
        assert.equal(out.data.account, account)
        assert(out.data.cacheOnly)
        send(5, 'mcpServer/tool/call', {
          threadId,
          server: 'geekworm_mail',
          tool: 'mail_send',
          arguments: {
            account,
            to: ['user@example.invalid'],
            subject: 'Test',
            body: 'Preview only',
            attachments: [{ path: doc }, { path: img }],
          },
        })
      }
      if (m.id === 5) {
        const out = JSON.parse(m.result.content[0].text)
        assert.equal(out.data?.mode, 'preview', out.code)
        assert.deepEqual(
          out.data.attachments.map((x) => x.size),
          [readFileSync(doc).length, readFileSync(img).length],
        )
        ok = true
        break
      }
    }
  } finally {
    clearTimeout(timer)
    child.stdin.end()
    child.kill()
  }
  assert(ok, 'Codex offline call failed')
  console.log('PASS Codex local MCP search and offline PDF/PNG preview')
}
