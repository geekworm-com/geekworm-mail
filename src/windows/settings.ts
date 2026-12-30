import { isDeepStrictEqual } from 'node:util'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, writeFileSync, rmSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { file, init, loadConfig, testAccount, Row } from '../config'
import { dataRoot } from '../local'
import { MailError } from '../model'
import { probe, explain } from '../setup'

// The editor exchanges JSON over private pipes. No credentials in arguments or stdout of the CLI.
export async function settings(version: string) {
  const dir = mkdtempSync(join(dataRoot(), 'tmp', 'settings-'))
  const exe = join(dir, 'settings.exe')
  try {
    writeFileSync(exe, Buffer.from(require('../../build/settings.json'), 'base64'), { flag: 'wx' })
    const child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], cwd: dir })
    const closed = once(child, 'close').catch(() => [-1])
    child.stdin.on('error', () => child.kill())
    const send = (obj: unknown) => child.stdin.write(JSON.stringify(obj) + '\n')
    let state: ReturnType<typeof loadConfig>
    const error = (e: unknown) => explain(e instanceof MailError ? e.message : 'LOCAL_OPERATION_FAILED')
    const lines = createInterface({ input: child.stdout })
    try {
      if (!existsSync(file)) init()
      state = loadConfig()
      send({
        version,
        folder: __dirname,
        accounts: state.rows,
        presets: require('../../build/providers.json'),
      })
    } catch (e) {
      send({ error: error(e), folder: __dirname })
      await closed
      throw e
    }
    for await (const line of lines) {
      try {
        const { action, index, item } = JSON.parse(line)
        if (item) {
          delete item.label
          if (!item.email?.trim()) throw new MailError('INVALID_CONFIG')
        }
        const rows = state.rows.map((r) => ({ ...r }))
        if (action === 'test') {
          const result = await probe(testAccount(item), item.password)
          send({ imap: explain(result.imap), smtp: explain(result.smtp) })
          continue
        }
        if (!Number.isInteger(index) || (!rows[index] && !(action === 'save' && index === -1)))
          throw new MailError('INVALID_INPUT')
        if (action === 'remove') rows.splice(index, 1)
        else if (action === 'default') rows.forEach((r, i) => (r.default = i === index))
        else if (action === 'save') {
          const old = rows[index]
          if (
            old &&
            !item.password &&
            (old.email !== item.email.toLowerCase() ||
              ['imap', 'smtp'].some((k) => !isDeepStrictEqual(old[k], item[k])))
          )
            throw new MailError('CREDENTIAL_TARGET_CHANGED')
          if (item.default) rows.forEach((r) => (r.default = false))
          rows[index < 0 ? rows.length : index] = { ...old, ...item } as Row
        } else throw new MailError('INVALID_INPUT')
        state = loadConfig({ expected: state.expected, rows })
        send({ accounts: state.rows })
      } catch (e) {
        send({ error: error(e) })
      }
    }
    if ((await closed)[0] !== 0) throw new MailError('LOCAL_OPERATION_FAILED')
    return { closed: true }
  } finally {
    rmSync(exe, { force: true })
    rmdirSync(dir)
  }
}
