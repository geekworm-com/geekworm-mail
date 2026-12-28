import { isSea } from 'node:sea'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, basename } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
const { parse: toml } = require('smol-toml')
import { parseTree, getNodeValue, modify, applyEdits, type Node, type ParseError } from 'jsonc-parser/lib/esm/main'
import { MailError } from './model'

const name = 'geekworm_mail'
const standalone = isSea()
const program = standalone ? process.execPath : __filename
const folder = dirname(program)
export const serverConfig = { command: process.execPath, args: standalone ? ['mcp'] : [program, 'mcp'] }
const paths = {
  codex: join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'),
  workbuddy: join(homedir(), '.workbuddy', 'mcp.json'),
}
type Client = keyof typeof paths
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
function parse(client: Client, text: string) {
  if (client === 'codex') return toml(text) as Record<string, unknown>
  const errors: ParseError[] = []
  const tree = parseTree(text, errors, { allowTrailingComma: true })
  if (!tree || tree.type !== 'object' || errors.length) throw new Error()
  function check(node: Node) {
    const keys = new Set<string>()
    for (const child of node.children ?? []) {
      if (child.type === 'property') {
        const key = child.children![0].value
        if (keys.has(key)) throw new Error()
        keys.add(key)
      }
      check(child)
    }
  }
  check(tree)
  return getNodeValue(tree) as Record<string, unknown>
}
function readConfig(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile() || stat.nlink !== 1) throw new MailError('UNSAFE_CLIENT_CONFIG')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path))
}
function inspect(client: Client) {
  const path = paths[client]
  const group = client === 'codex' ? 'mcp_servers' : 'mcpServers'
  try {
    const original = readConfig(path)
    const text = original?.replace(/^\uFEFF/, '') ?? (client === 'codex' ? '' : '{}')
    const doc = parse(client, text)
    if (!Object.hasOwn(doc, group)) doc[group] = {}
    const servers = doc[group]
    if (!object(servers)) throw new Error()
    const entry = servers[name]
    const match = object(entry) && typeof entry.command === 'string' && !('url' in entry) &&
      entry.command.toLowerCase() === serverConfig.command.toLowerCase() &&
      isDeepStrictEqual(entry.args, serverConfig.args)
    const state = !Object.hasOwn(servers, name) ? 'absent' : !match ? 'conflict' :
      entry.enabled === false || entry.disabled === true ? 'disabled' : 'registered'
    return { client, path, original, text, doc, group, servers, state }
  } catch { throw new MailError('INVALID_' + client.toUpperCase() + '_CONFIG') }
}
function plan(client: Client, add: boolean) {
  const { path, original, text, doc, group, servers, state } = inspect(client)
  if (state === 'conflict') throw new MailError('CLIENT_ENTRY_CONFLICT')
  if (add === (state !== 'absent')) return { path, state, changed: false }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  let next: string
  if (client === 'codex') {
    if (add) next = text + (text && !text.endsWith('\n') ? eol : '') +
      ['[mcp_servers.geekworm_mail]', 'command = ' + JSON.stringify(serverConfig.command),
        'args = ' + JSON.stringify(serverConfig.args), ''].join(eol)
    else {
      const lines = text.split('\n')
      const start = lines.findIndex(l => /^\s*\[\s*mcp_servers\s*\.\s*geekworm_mail\s*\]\s*(?:#.*)?$/.test(l))
      if (start < 0) throw new MailError('UNSUPPORTED_CODEX_CONFIG')
      let end = start + 1
      while (end < lines.length && !/^\s*\[/.test(lines[end])) end++
      while (end > start + 1 && /^\s*(#.*)?$/.test(lines[end - 1])) end--
      next = [...lines.slice(0, start), ...lines.slice(end)].join('\n')
    }
  } else {
    next = applyEdits(text, modify(text, [group, name], add ? serverConfig : undefined,
      { formattingOptions: { insertSpaces: true, tabSize: 2, eol } }))
  }
  if (add) servers[name] = serverConfig
  else delete servers[name]
  try {
    const actual = parse(client, next)
    if (!Object.hasOwn(actual, group)) actual[group] = {}
    if (!isDeepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(doc)))) throw new Error()
  } catch { throw new MailError('UNSUPPORTED_CLIENT_CONFIG') }
  return { path, state: add ? 'registered' : 'absent', changed: true, apply() {
    mkdirSync(dirname(path), { recursive: true })
    const tmp = path + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(tmp, (original?.startsWith('\uFEFF') ? '\uFEFF' : '') + next, { flag: 'wx', flush: true })
      if (readConfig(path) !== original) throw new MailError('CLIENT_CONFIG_CHANGED')
      renameSync(tmp, path)
    } finally { rmSync(tmp, { force: true }) }
  } }
}

const packaged = require('../build/installer.json')
function pathTool(remove: boolean, checkBusy = false) {
  const file = join(tmpdir(), 'geekworm-path-' + randomUUID() + '.exe')
  try {
    writeFileSync(file, Buffer.from(packaged.exe, 'base64'), { flag: 'wx' })
    const args = [remove ? '--remove-path' : '--path-status', folder]
    if (checkBusy) args.push(String(process.pid))
    const run = spawnSync(file, args, { windowsHide: true })
    if (run.status === 11) throw new MailError('EXE_BUSY')
    if (run.status === 10 && !remove) return true
    if (run.status !== 0) throw new MailError('PATH_CHECK_FAILED')
    return false
  } finally {
    // Antivirus may briefly keep the exited helper open.
    try { rmSync(file, { force: true }) } catch { /* temporary executable only */ }
  }
}
function status(client: Client) {
  try { return inspect(client).state } catch { return 'invalid' }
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
    return { version, program, userPath, clients, paths }
  }
  if (op !== '--uninstall' || (args.length && (args.length !== 1 || client !== '--confirmed')))
    throw new MailError('INVALID_INPUT')
  if (basename(program).toLowerCase() !== (standalone ? 'geekworm-mail.exe' : 'geekworm-mail.cjs') ||
      existsSync(join(folder, standalone ? 'geekworm-mail.cjs' : 'geekworm-mail.exe')))
    throw new MailError('UNSAFE_INSTALL_LOCATION')
  const updates = (['codex', 'workbuddy'] as const)
    .filter(key => clients[key] !== 'conflict').map(key => plan(key, false)).filter(p => p.changed)
  const files: string[] = []
  const same = (file: string, bytes: Buffer) => existsSync(file) && lstatSync(file).isFile() && readFileSync(file).equals(bytes)
  const installer = join(folder, 'install.exe')
  if (same(installer, Buffer.from(packaged.exe, 'base64'))) files.push(installer)
  const launcher = join(folder, 'geekworm-mail.cmd')
  if (!standalone && same(launcher, Buffer.from(packaged.cmd, 'base64'))) files.push(launcher)
  const hash = digest(program)
  if (existsSync(program + '.sha256') && readFileSync(program + '.sha256','utf8').split(/\s/)[0] === Buffer.from(hash,'base64').toString('hex'))
    files.push(program + '.sha256')
  const userPath = pathTool(false, standalone && args.length > 0)
  const summary = { clients, unregister: updates.map(u => u.path), removePath: userPath ? folder : null,
    removeFiles: [...files, program], keep: ['config.ini', 'user data', 'skills', 'other files'] }
  if (!args.length) return { ...summary, mode: 'preview' }
  for (const update of updates) update.apply?.()
  if (userPath) pathTool(true)
  for (const file of files) rmSync(file)
  if (!standalone) {
    rmSync(program)
    return { ...summary, mode: 'removed' }
  }
  // Windows keeps the executing image locked until this CLI exits.
  const dir = join(process.env.LOCALAPPDATA!, 'Geekworm', 'Mail', 'tmp')
  mkdirSync(dir, { recursive: true })
  const worker = join(dir, 'uninstall-' + randomUUID() + '.exe')
  writeFileSync(worker, Buffer.from(packaged.exe, 'base64'), { flag: 'wx' })
  const child = spawn(worker, ['--finish', folder, String(process.pid), hash],
    { stdio: 'ignore', windowsHide: true, detached: true, cwd: dir })
  await new Promise<void>((ok, fail) => { child.once('spawn', ok); child.once('error', fail) })
  child.unref()
  return { ...summary, mode: 'removal_scheduled', verify: program }
}
