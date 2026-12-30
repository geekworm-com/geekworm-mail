import { MailError } from '../model'

export const windows = false
export const serverConfig = { command: process.execPath, args: [__filename, 'mcp'] }
export function clientCommand(..._args: unknown[]): never {
  throw new MailError('UNSUPPORTED_COMMAND')
}
export const installerClients = clientCommand
export async function settings(_version: string) {
  throw new MailError('UNSUPPORTED_COMMAND')
}
