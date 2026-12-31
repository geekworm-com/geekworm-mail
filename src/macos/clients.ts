import { dataArgs } from '../directory'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

export const serverConfig = { command: process.execPath, args: [__filename, ...dataArgs, 'mcp'] }
export const paths = {
  codex: join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'),
}
export function matchesServer(command: string, args: unknown) {
  return command === serverConfig.command && isDeepStrictEqual(args, serverConfig.args)
}
