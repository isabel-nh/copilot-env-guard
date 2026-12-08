import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { compileWrapper } from './commit.ts'
import { evaluate, type Deps } from './guard.ts'

const CONFIG = join(homedir(), '.copilot', 'env-guard.json')

function emit(reason: string): never {
  const text = `env-guard: ${reason}`
  process.stdout.write(JSON.stringify({ permissionDecision: 'deny', permissionDecisionReason: text, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: text } }))
  process.exit(0)
}

const deps: Deps = {
  git(argv) {
    const env = { ...process.env }
    delete env.GIT_EXEC_PATH
    try {
      const stdout = execFileSync(argv[0]!, argv.slice(1), { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env })
      return { exitCode: 0, stdout }
    } catch {
      return { exitCode: 1, stdout: '' }
    }
  },
  realpath(path) {
    try {
      return realpathSync(path)
    } catch {
      return undefined
    }
  },
  readFile(path) {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return undefined
    }
  },
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}') as Record<string, any>
  let options: Record<string, unknown> = {}
  try {
    options = JSON.parse(readFileSync(CONFIG, 'utf8'))
  } catch {}
  if (options.enabled !== false) {
    const reason = evaluate(
      {
        tool: String(input.tool_name ?? input.toolName ?? ''),
        args: (input.tool_input ?? input.toolArgs ?? {}) as Record<string, unknown>,
        cwd: String(input.cwd ?? process.cwd()).replace(/\\/g, '/'),
        commitWrapper: compileWrapper(options.commitWrapper),
      },
      deps,
    )
    if (reason !== undefined) emit(reason)
  }
} catch (err) {
  emit(`its guard failed (${err instanceof Error ? err.message : String(err)}).`)
}
