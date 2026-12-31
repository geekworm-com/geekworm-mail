import { isAbsolute, join, resolve, parse } from 'node:path'
import { lstatSync, mkdirSync } from 'node:fs'
import { MailError } from './model'

// Resolve once, before any platform module captures a path.
function select() {
  if (process.argv[2] !== '--data-dir') return
  const value = process.argv[3]
  if (!value || !isAbsolute(value) || resolve(value) === parse(value).root)
    throw new MailError('INVALID_DATA_DIRECTORY')
  const root = resolve(value)
  for (const name of ['', 'credentials', 'attachments', 'eml', 'tmp', 'logs']) {
    const dir = join(root, name)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const st = lstatSync(dir)
    if (
      !st.isDirectory() ||
      (process.platform === 'darwin' && (st.uid !== process.getuid!() || st.mode & 0o077))
    )
      throw new MailError('INVALID_DATA_DIRECTORY')
  }
  for (const name of ['mail.sqlite', 'mail.sqlite-shm', 'mail.sqlite-wal', 'config.json']) {
    const st = lstatSync(join(root, name), { throwIfNoEntry: false })
    if (st && (!st.isFile() || st.nlink !== 1)) throw new MailError('INVALID_DATA_DIRECTORY')
  }
  return root
}
export const customRoot = (() => {
  try {
    return select()
  } catch {
    const msg = JSON.stringify({ status: 'error', code: 'INVALID_DATA_DIRECTORY' })
    if (process.argv[4] === 'mcp') console.error(msg)
    else console.log(msg)
    process.exit(1)
  }
})()

export const dataArgs = customRoot ? ['--data-dir', customRoot] : []
