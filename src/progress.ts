import { randomUUID } from 'node:crypto'
import { MailError } from './model'
export type Range = { from: string; until: string }
export type Progress = {
  hidden?: boolean
  role?:string
  validity: number
  high?: number
  covered: Range[]
  lastSuccess?: string
  gaps?: { uid: number; code: string }[]
  flagCursor?: number
  pending?: { range: Range; remaining: number; firstUid?: number; stage: string }
  error?: string
}
export type State = {
  folders: Record<string, Progress>
  lease?: { token: string; expires: number }
  lastError?: string
}
export type Flags = { uid: number; seen: boolean; flagged: boolean; labels?:string[] }
export function state(json: string): State {
  const value = JSON.parse(json)
  value.folders = Object.assign(Object.create(null), value.folders)
  return value
}
export function acquire(s: State) {
  if (s.lease && s.lease.expires > Date.now()) throw new MailError('SYNC_BUSY')
  s.lease = { token: randomUUID(), expires: Date.now() + 180000 }
  return s.lease.token
}
export function mergeRanges(ranges: Range[]) {
  const out: Range[] = []
  for (const r of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
    const tail = out.at(-1)
    if (!tail || tail.until < r.from) out.push({ ...r })
    else if (tail.until < r.until) tail.until = r.until
  }
  return out
}
