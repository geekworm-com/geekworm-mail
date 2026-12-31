import { dataArgs } from '../directory'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { MailError } from '../model'

export const program = __filename
export const folder = dirname(program)
const launcher = join(folder, 'install.exe')
const workBuddyNode = /[\\/]\.workbuddy[\\/]binaries[\\/]node[\\/]/i.test(process.execPath)
export const serverConfig = workBuddyNode && existsSync(launcher)
  ? { command: launcher, args: ['--mcp',...dataArgs] }
  : { command: process.execPath, args: [program,...dataArgs, 'mcp'] }
export const paths = {
  codex: join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'),
  workbuddy: join(homedir(), '.workbuddy', 'mcp.json'),
}

export function matchesServer(command: string, args: unknown) {
  return ((command.toLowerCase() === process.execPath.toLowerCase() && isDeepStrictEqual(args, [program,...dataArgs, 'mcp'])) ||
    (command.toLowerCase() === launcher.toLowerCase() && isDeepStrictEqual(args, ['--mcp',...dataArgs])))
}

export function registeredFolder(command: string, args: unknown[]) {
  if (basename(command).toLowerCase() === 'install.exe' && isDeepStrictEqual(args, ['--mcp',...dataArgs]))
    return dirname(command)
  if (command.toLowerCase() === process.execPath.toLowerCase() && isDeepStrictEqual(args.slice(1), [...dataArgs, 'mcp']) &&
      args.length > 0 && typeof args[0] === 'string' && basename(args[0]) === 'geekworm-mail.cjs')
    return dirname(args[0])
}

const packaged = require('../../build/installer.json')
export function pathTool(remove: boolean) {
  const file = join(tmpdir(), 'geekworm-path-' + randomUUID() + '.exe')
  try {
    writeFileSync(file, Buffer.from(packaged.exe, 'base64'), { flag: 'wx' })
    const args = [remove ? '--remove-path' : '--path-status', folder]
    const run = spawnSync(file, args, { windowsHide: true })
    if (run.status === 10 && !remove) return true
    if (run.status !== 0) throw new MailError('PATH_CHECK_FAILED')
    return false
  } finally {
    // Antivirus may briefly keep the exited helper open.
    try { rmSync(file, { force: true }) } catch { /* temporary executable only */ }
  }
}

export function onProcessPath() {
  return (process.env.PATH ?? '').split(';').some(part =>
    part.trim().replace(/^"|"$/g, '').replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() === folder.toLowerCase())
}

export function companionFiles() {
  const files: string[] = []
  const same = (file: string, bytes: Buffer) => existsSync(file) && lstatSync(file).isFile() && readFileSync(file).equals(bytes)
  const installer = join(folder, 'install.exe')
  if (same(installer, Buffer.from(packaged.exe, 'base64'))) files.push(installer)
  const launcher = join(folder, 'geekworm-mail.cmd')
  if (same(launcher, Buffer.from(packaged.cmd, 'base64'))) files.push(launcher)
  return files
}
