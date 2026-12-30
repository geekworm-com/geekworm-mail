import { basename } from 'node:path'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { MailError } from '../model'
import { inspect, name, object, plan, status } from '../clients'
import { paths, folder, program, registeredFolder, onProcessPath, pathTool, companionFiles } from './clients'

export { serverConfig } from './clients'
export { settings } from './settings'
export const windows = true

// Read only registration metadata without executing code in the selected destination.
export function installerClients() {
  return Object.fromEntries((['codex','workbuddy'] as const).map(client => {
    try {
      const {servers, state} = inspect(client)
      const entry = servers[name]
      if (state === 'absent') return [client, 'absent']
      if (object(entry) && typeof entry.command === 'string' && !('url' in entry) &&
          entry.enabled !== false && entry.disabled !== true && Array.isArray(entry.args)) {
        const dir = registeredFolder(entry.command, entry.args)
        if (dir) return [client, dir]
      }
    } catch { /* Leave inaccessible or conflicting entries alone. */ }
    return [client, 'unavailable']
  }))
}
function digest(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('base64')
}
export async function clientCommand(op: string, args: string[], version: string) {
  const [client] = args
  if (op === '--register' || op === '--unregister') {
    if (args.length !== 1 || (client !== 'codex' && client !== 'workbuddy')) throw new MailError('INVALID_INPUT')
    const update = plan(client, op === '--register')
    update.apply?.()
    return { client, path: update.path, state: update.state, changed: update.changed }
  }
  const clients = { codex: status('codex'), workbuddy: status('workbuddy') }
  if (op === '--status' && !args.length) {
    let userPath
    try { userPath = pathTool(false) } catch { userPath = null }
    const processPath = onProcessPath()
    return { version, program, userPath, processPath, clients, paths }
  }
  if (op !== '--uninstall' || (args.length && (args.length !== 1 || client !== '--confirmed')))
    throw new MailError('INVALID_INPUT')
  if (basename(program).toLowerCase() !== 'geekworm-mail.cjs')
    throw new MailError('UNSAFE_INSTALL_LOCATION')
  const updates = (['codex', 'workbuddy'] as const)
    .filter(key => clients[key] !== 'conflict').map(key => plan(key, false)).filter(p => p.changed)
  const files = companionFiles()
  const hash = digest(program)
  if (existsSync(program + '.sha256') && readFileSync(program + '.sha256','utf8').split(/\s/)[0] === Buffer.from(hash,'base64').toString('hex'))
    files.push(program + '.sha256')
  const userPath = pathTool(false)
  const summary = { clients, unregister: updates.map(u => u.path), removePath: userPath ? folder : null, removeMatchingShortcuts: true,
    removeFiles: [...files, program], keep: ['config.json', 'user data', 'skills', 'other files'] }
  if (!args.length) return { ...summary, mode: 'preview' }
  for (const update of updates) update.apply?.()
  pathTool(true)
  for (const file of files) rmSync(file)
  rmSync(program)
  return { ...summary, mode:'removed' }
}
