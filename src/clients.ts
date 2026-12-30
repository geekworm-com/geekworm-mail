import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { serverConfig, paths, matchesServer } from '@platform/clients'
const { parse: toml } = require('smol-toml')
import { parseTree, getNodeValue, modify, applyEdits, type Node, type ParseError } from 'jsonc-parser/lib/esm/main'
import { MailError } from './model'

export const name = 'geekworm_mail'
type Client = keyof typeof paths
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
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
export function inspect(client: Client) {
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
      matchesServer(entry.command, entry.args)
    const state = !Object.hasOwn(servers, name) ? 'absent' : !match ? 'conflict' :
      entry.enabled === false || entry.disabled === true ? 'disabled' : 'registered'
    return { client, path, original, text, doc, group, servers, state }
  } catch { throw new MailError('INVALID_' + client.toUpperCase() + '_CONFIG') }
}
export function plan(client: Client, add: boolean) {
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

export function status(client: Client) {
  try { return inspect(client).state } catch { return 'invalid' }
}
