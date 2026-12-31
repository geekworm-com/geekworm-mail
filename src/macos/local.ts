import { customRoot } from '../directory'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { MailError } from '../model'

const root = customRoot ?? join(homedir(), 'Library', 'Application Support', 'Geekworm Mail')
export const configFile = join(root, 'config.json')

function privateDir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.uid !== process.getuid!()) throw new MailError('INVALID_DATA_DIRECTORY')
  if ((stat.mode & 0o777) !== 0o700) chmodSync(path, 0o700)
  return path
}
export function dataRoot(readOnly = false) {
  if (readOnly) {
    for (const path of [root, join(root, 'credentials')]) {
      const st = lstatSync(path, { throwIfNoEntry: false })
      if (st && (!st.isDirectory() || st.uid !== process.getuid!() || (st.mode & 0o077)))
        throw new MailError('INVALID_DATA_DIRECTORY')
    }
    return root
  }
  privateDir(root)
  for (const name of ['credentials', 'tmp']) privateDir(join(root, name))
  return root
}
export function attachmentCache() {
  if(customRoot) return privateDir(join(customRoot,'attachments'))
  return privateDir(join(homedir(), 'Library', 'Caches', 'Geekworm Mail'))
}
export function secretPath(id: string, readOnly = false) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new MailError('INVALID_ACCOUNT')
  const path = join(dataRoot(readOnly), 'credentials', id + '.cred')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat) {
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid!())
      throw new MailError('CREDENTIAL_UNAVAILABLE')
    if (!readOnly && (stat.mode & 0o777) !== 0o600) chmodSync(path, 0o600)
  }
  return path
}
export function encodeCredential(data: Buffer) {
  return Buffer.from(data.toString('base64'), 'ascii')
}
export function decodeCredential(data: Buffer) {
  const decoded = Buffer.from(data.toString('ascii'), 'base64')
  if (!encodeCredential(decoded).equals(data)) throw new MailError('CREDENTIAL_UNAVAILABLE')
  return decoded
}

export async function promptPassword() {
  const input = process.stdin
  const wasRaw = input.isRaw
  const chars: string[] = []
  input.setRawMode(true)
  try {
    process.stderr.write('Client password (hidden, Enter to finish, Esc to cancel): ')
    input.setEncoding('utf8')
    for await (const chunk of input.iterator({ destroyOnReturn: false })) {
      for (const c of String(chunk)) {
        if (c === '\r' || c === '\n') return Buffer.from(chars.join(''))
        if (c === '\x03' || c === '\x04' || c === '\x1b') throw new MailError('CREDENTIAL_CANCELLED')
        if (c === '\x7f' || c === '\b') chars.pop()
        else if (c >= ' ') chars.push(c)
      }
    }
    throw new MailError('CREDENTIAL_CANCELLED')
  } finally {
    input.setRawMode(wasRaw)
    input.pause()
    process.stderr.write('\n')
  }
}

// Publish a fully written key once, including when two CLI/MCP processes start together.
function previewKey(create: boolean) {
  const path = join(dataRoot(), 'credentials', 'preview.key')
  if (create && !lstatSync(path, { throwIfNoEntry: false })) {
    const tmp = path + '.' + randomUUID()
    try {
      writeFileSync(tmp, randomBytes(32), { flag: 'wx', mode: 0o600, flush: true })
      try {
        linkSync(tmp, path)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size !== 32 || stat.uid !== process.getuid!() || (stat.mode & 0o077))
    throw new MailError('INVALID_PREVIEW_KEY')
  return readFileSync(path)
}
export function protectPreview(data: Buffer) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', previewKey(true), nonce)
  return Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()])
}
export function unprotectPreview(data: Buffer) {
  try {
    if (data.length < 28) throw new Error()
    const cipher = createDecipheriv('aes-256-gcm', previewKey(false), data.subarray(0, 12))
    cipher.setAuthTag(data.subarray(-16))
    return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])
  } catch {
    throw new MailError('INVALID_PREVIEW')
  }
}
