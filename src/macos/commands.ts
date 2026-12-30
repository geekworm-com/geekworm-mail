import { homedir } from 'node:os'
import { dirname, join, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { MailError } from '../model'
import { plan, status } from '../clients'
import { paths } from './clients'
export { serverConfig } from './clients'

export const windows = false
export function installerClients(): never { throw new MailError('UNSUPPORTED_COMMAND') }
export async function settings(_version: string) { throw new MailError('UNSUPPORTED_COMMAND') }

const base = join(homedir(), '.local')
const folder = join(base, 'share', 'geekworm-mail')
const program = join(folder, 'geekworm-mail.cjs')
const launcher = join(base, 'bin', 'geekworm-mail')
const receipt = join(folder, 'install.json')
const pending = join(folder, '.uninstall-preview')
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'"

function read(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid!())
    throw new MailError('UNSAFE_INSTALL_LOCATION')
  return readFileSync(path)
}
function publish(path: string, data: Buffer, mode: number, previous?: Buffer) {
  const tmp = path + '.' + randomUUID()
  try {
    writeFileSync(tmp, data, { flag: 'wx', mode, flush: true })
    if (previous) {
      if (!read(path)?.equals(previous)) throw new MailError('INSTALL_CONFLICT')
      renameSync(tmp, path)
    } else {
      // Publish complete bytes without overwriting a concurrently created file.
      linkSync(tmp, path)
    }
  } finally {
    rmSync(tmp, { force: true })
  }
}
// Only fixed paths and exact installed bytes are eligible for replacement or removal.
function snapshot() {
  for (const dir of [base, dirname(folder), folder, dirname(launcher)]) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (stat && (!stat.isDirectory() || stat.uid !== process.getuid!()))
      throw new MailError('UNSAFE_INSTALL_LOCATION')
  }
  const app = read(program), bin = read(launcher), record = read(receipt)
  if (!app && !bin && !record) return
  if (!app || !bin || !record || !record.equals(manifest(app, bin)))
    throw new MailError('INSTALL_CONFLICT')
  return { app, bin, record }
}
function manifest(app: Buffer, bin: Buffer) {
  return Buffer.from(JSON.stringify({ app: hash(app), launcher: hash(bin) }) + '\n')
}
function install(version: string) {
  const before = snapshot()
  const app = readFileSync(__filename)
  const bin = Buffer.from('#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(program) + ' "$@"\n')
  const record = manifest(app, bin)
  if (before?.record.equals(record)) return { version, program, launcher, changed: false }
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  mkdirSync(dirname(launcher), { recursive: true, mode: 0o700 })
  const files: [string, Buffer, Buffer | undefined, number][] = [
    [program, app, before?.app, 0o600],
    [launcher, bin, before?.bin, 0o700],
    [receipt, record, before?.record, 0o600],
  ]
  let written = 0
  try {
    for (const [path, data, old, mode] of files) {
      publish(path, data, mode, old)
      written++
    }
  } catch (e) {
    for (const [path, data, old, mode] of files.slice(0, written).reverse()) {
      if (!read(path)?.equals(data)) continue
      if (old) publish(path, old, mode, data)
      else rmSync(path)
    }
    throw e
  }
  return { version, program, launcher, changed: true }
}

export function clientCommand(op: string, args: string[], version: string) {
  if (op === '--install-macos' && !args.length) return install(version)
  if (!isAbsolute(paths.codex)) throw new MailError('INVALID_CODEX_HOME')
  if (op === '--register' || op === '--unregister') {
    if (args.length !== 1 || args[0] !== 'codex') throw new MailError('INVALID_INPUT')
    const update = plan('codex', op === '--register')
    update.apply?.()
    return { client: 'codex', path: update.path, state: update.state, changed: update.changed }
  }
  const clients = { codex: status('codex') }
  if (op === '--status' && !args.length) {
    const processPath = (process.env.PATH ?? '').split(':').includes(dirname(launcher))
    return { version, program: __filename, node: process.execPath, launcher, processPath, clients, paths }
  }
  if (op !== '--uninstall' || (args.length && (args.length !== 1 || args[0] !== '--confirmed')))
    throw new MailError('INVALID_INPUT')
  if (__filename !== program) throw new MailError('UNSAFE_INSTALL_LOCATION')
  const installed = snapshot()
  if (!installed) throw new MailError('UNSAFE_INSTALL_LOCATION')
  const update = clients.codex === 'conflict' ? undefined : plan('codex', false)
  const summary = {
    clients, unregister: update?.changed ? [update.path] : [],
    removeFiles: [launcher, receipt, program], keep: ['config.json', 'user data', 'skills', 'other files'],
  }
  const fingerprint = hash(JSON.stringify([summary, hash(installed.record),
    update?.changed ? hash(readFileSync(paths.codex)) : null]))
  const prior = read(pending)
  if (prior && !/^geekworm-mail [a-f0-9]{64}$/.test(prior.toString()))
    throw new MailError('INSTALL_CONFLICT')
  const preview = Buffer.from('geekworm-mail ' + fingerprint)
  if (!args.length) {
    publish(pending, preview, 0o600, prior)
    return { ...summary, mode: 'preview' }
  }
  if (!prior?.equals(preview)) throw new MailError('UNINSTALL_PREVIEW_REQUIRED')
  rmSync(pending)
  update?.apply?.()
  for (const file of summary.removeFiles) rmSync(file)
  return { ...summary, mode: 'removed' }
}
