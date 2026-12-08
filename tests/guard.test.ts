import { expect, test } from './testing.ts'
import { evaluate, type Deps } from '../hooks/guard.ts'

const ENV = 'API_KEY=abc123\nPORT=5432\nDEBUG=true\n'

function deps(status = '', exitCode = 0, calls: string[][] = []): Deps {
  return {
    git: argv => (calls.push(argv), { exitCode, stdout: status }),
    realpath: p => (p === '/repo/link' ? '/repo/.env' : undefined),
    readFile: () => ENV,
  }
}
const call = (tool: string, args: Record<string, unknown>) => ({ tool, args, cwd: 'C:/repo' })

test('view of .env returns redacted content in the deny reason', () => {
  const r = evaluate(call('view', { path: '/repo/.env' }), deps())!
  expect(r).toContain('API_KEY=[redacted]')
  expect(r).toContain('PORT=5432')
  expect(r).not.toContain('abc123')
})

test('view of a symlink to .env is redacted; view_range windows the output', () => {
  const r = evaluate(call('view', { path: '/repo/link', view_range: [2, 2] }), deps())!
  expect(r).toContain('2. PORT=5432')
  expect(r).not.toContain('API_KEY')
})

test('view of an ordinary file is allowed', () => {
  expect(evaluate(call('view', { path: '/repo/a.ts' }), deps())).toBeUndefined()
})

test('edit, create and apply_patch on .env are denied', () => {
  expect(evaluate(call('edit', { path: '/repo/.env.local' }), deps())).toContain('blocked')
  expect(evaluate(call('create', { path: '/repo/link' }), deps())).toContain('blocked')
  expect(evaluate(call('apply_patch', { patch: '*** Update File: app/.env\n' }), deps())).toContain('blocked')
  expect(evaluate(call('edit', { path: '/repo/a.ts' }), deps())).toBeUndefined()
})

test('grep with a .env path or glob is denied; a directory search runs', () => {
  expect(evaluate(call('grep', { pattern: 'x', paths: ['/repo/.env'] }), deps())).toContain('grep blocked')
  expect(evaluate(call('grep', { pattern: 'x', glob: '**/.env.*' }), deps())).toContain('grep blocked')
  expect(evaluate(call('grep', { pattern: 'x', paths: '/repo' }), deps())).toBeUndefined()
})

test('shell commands naming .env are denied in bash and powershell', () => {
  expect(evaluate(call('bash', { command: 'cat .env' }), deps())).toContain('references a .env file')
  expect(evaluate(call('powershell', { command: 'Get-Content .env' }), deps())).toContain('references a .env file')
  expect(evaluate(call('bash', { command: 'ls' }), deps())).toBeUndefined()
})

test('git may name .env.example only', () => {
  expect(evaluate(call('bash', { command: 'git add .env.example' }), deps())).toBeUndefined()
  expect(evaluate(call('bash', { command: 'git add .env' }), deps())).toContain('other than .env.example')
})

test('commit mentioning .env runs on a clean tree and is denied with a staged .env', () => {
  const cmd = 'git commit -m "Retire .env hooks"'
  expect(evaluate(call('bash', { command: cmd }), deps('M  a.ts\0'))).toBeUndefined()
  expect(evaluate(call('bash', { command: cmd }), deps('A  .env\0'))).toContain('staged or modified')
  expect(evaluate(call('bash', { command: cmd }), deps('', 1))).toContain('git status failed')
})

test('PR title mentioning .env runs without consulting git', () => {
  const calls: string[][] = []
  expect(evaluate(call('bash', { command: 'gh pr create --title "Redact .env on read"' }), deps('A  .env\0', 0, calls))).toBeUndefined()
  expect(calls).toEqual([])
})
