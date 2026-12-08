import { envFilesInStatus, splitCommit, STATUS_ARGS } from './commit.ts'
import { redactEnv } from './redact.ts'
import { bashVerdict, isEnvGlob, isEnvPath, type BashVerdict } from './rules.ts'

export type Deps = {
  git: (argv: string[]) => { exitCode: number; stdout: string }
  realpath: (path: string) => string | undefined
  readFile: (path: string) => string | undefined
}

export type Call = { tool: string; args: Record<string, unknown>; cwd: string; commitWrapper?: RegExp }

const ASK = 'These files commonly contain secrets. Ask the user to share specific values directly if needed.'
const SHELLS = new Set(['bash', 'powershell'])
const EDITORS = new Set(['edit', 'create', 'str_replace_editor', 'str_replace_based_edit_tool', 'apply_patch'])

const REASON: Record<Exclude<BashVerdict, 'allow'>, string> = {
  deny: `The command references a .env file. Read it with the view tool instead: the hook returns it with secret values redacted. ${ASK}`,
  'deny-git': 'The git command references a .env file other than .env.example, the only one permitted.',
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function targetsEnv(path: string, deps: Deps): boolean {
  if (isEnvPath(path)) return true
  const real = deps.realpath(path)
  return real !== undefined && isEnvPath(real)
}

function patchPaths(text: string): string[] {
  return [...text.matchAll(/^\*\*\* (?:Update|Add|Delete) File:\s*(.+)$/gm)].map(m => m[1]!.trim())
}

function viewEnv(path: string, range: unknown, deps: Deps): string {
  const text = deps.readFile(path)
  if (text === undefined) return `Could not read ${path} for redaction. ${ASK}`
  const lines = redactEnv(text).split('\n')
  let start = 1
  let end = lines.length
  if (Array.isArray(range) && typeof range[0] === 'number') {
    start = Math.max(1, range[0])
    if (typeof range[1] === 'number' && range[1] !== -1) end = Math.min(lines.length, range[1])
  }
  const body = lines.slice(start - 1, end).map((l, i) => `${start + i}. ${l}`).join('\n')
  return `Direct reads of .env files are blocked. This is ${path} with secret values redacted. Only key names, booleans, null words, empty values and short numbers under non-secret keys are shown. ${ASK}\n${body}`
}

// Returns a deny reason, or undefined to allow the call.
export function evaluate(call: Call, deps: Deps): string | undefined {
  const { tool, args } = call

  if (tool === 'view') {
    const path = str(args.path)
    return path !== undefined && targetsEnv(path, deps) ? viewEnv(path, args.view_range, deps) : undefined
  }

  if (EDITORS.has(tool)) {
    const paths = [str(args.path), str(args.file_path)].filter((p): p is string => p !== undefined)
    for (const key of ['patch', 'input', 'diff']) {
      const text = str(args[key])
      if (text !== undefined) paths.push(...patchPaths(text))
    }
    const hit = paths.find(p => targetsEnv(p, deps))
    return hit === undefined ? undefined : `${tool} blocked on ${hit}: .env files are read-only through the redacted view tool. Ask the user to make the change.`
  }

  if (tool === 'grep') {
    const raw = args.paths ?? args.path
    const paths = (Array.isArray(raw) ? raw : [raw]).filter((p): p is string => typeof p === 'string')
    const bad = paths.find(p => isEnvPath(p))
    if (bad !== undefined) return `grep blocked: search .env files with the view tool, which redacts secret values (${bad}). ${ASK}`
    const glob = str(args.glob)
    if (glob !== undefined && isEnvGlob(glob)) return `grep blocked: the glob ${glob} targets .env files. Use the view tool, which redacts secret values. ${ASK}`
    return undefined
  }

  if (SHELLS.has(tool)) {
    const command = str(args.command) ?? ''
    const verdict = bashVerdict(command)
    if (verdict === 'allow') return undefined
    const deny = REASON[verdict]
    if (!/\b(commit|pr)\b/.test(command) && !call.commitWrapper?.test(command)) return deny
    const commit = splitCommit(command, call.cwd, call.commitWrapper)
    if (commit === undefined || commit.isUnsafe) return deny
    const rest = bashVerdict(commit.rest)
    if (rest !== 'allow') return REASON[rest]
    if (commit.repo === undefined) return undefined
    const status = deps.git(STATUS_ARGS(commit.repo))
    if (status.exitCode !== 0) return `The commit message mentions .env and git status failed in ${commit.repo}, so no .env file could be ruled out.`
    const files = envFilesInStatus(status.stdout)
    if (files.length > 0) return `The commit message mentions .env while ${files.join(', ')} ${files.length === 1 ? 'is' : 'are'} staged or modified in ${commit.repo}.`
  }
  return undefined
}
