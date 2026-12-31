// Optional P4 check after installation. Only discover tools, never invoke a mail operation.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const serverName = 'geekworm_mail'
const launcher = join(homedir(), '.local/bin/geekworm-mail')
const expected = JSON.parse(execFileSync(launcher, ['--mcp-config'])).mcpServers[serverName]
const registration = JSON.parse(execFileSync('codex', ['mcp', 'get', serverName, '--json']))
assert.equal(registration.enabled, true)
assert.equal(registration.transport.command, expected.command)
assert.deepEqual(registration.transport.args, expected.args)
const data = join(homedir(), 'Library/Application Support/Geekworm Mail')
const existed = existsSync(data)
const engine = spawn('codex', ['app-server', '--stdio'], {
  timeout: 30000, stdio: ['pipe', 'pipe', 'ignore'],
})
const send = message => engine.stdin.write(JSON.stringify(message) + '\n')
const lines = createInterface({ input: engine.stdout })
try {
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'geekworm_p4', version: '1.0.0' } } })
  let discovered = false
  for await (const line of lines) {
    const response = JSON.parse(line)
    if (response.error) throw Error('Codex error ' + response.error.code)
    if (response.id === 1) {
      send({ method: 'initialized' })
      send({ id: 2, method: 'mcpServerStatus/list', params: { serverName } })
    }
    if (response.id === 2) {
      const server = response.result.data.find(item => item.name === serverName)
      assert(server, 'Codex did not discover geekworm_mail')
      const names = Object.keys(server.tools).sort()
      assert.deepEqual(names, 'accounts delete draft flags flags_get folder get media move search search_local send stats stats_local sync sync_status thread'.split(' ').map(n => 'mail_' + n))
      assert.equal(existsSync(data), existed)
      console.log('PASS Codex app-server', names.join(', '))
      discovered = true
      break
    }
  }
  assert(discovered, 'Codex closed before discovery finished')
} finally {
  engine.stdin.end()
}
