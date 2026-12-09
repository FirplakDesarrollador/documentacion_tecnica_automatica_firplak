#!/usr/bin/env node
// Launches an MCP server with the repo's `.env` loaded into its environment.
// Lets `.mcp.json` (Claude Code) reference servers without copying any secret
// into config files. Usage: node scripts/mcp-with-env.mjs <command> [...args]
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = resolve(repoRoot, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const [command, ...args] = process.argv.slice(2)
if (!command) {
  console.error('mcp-with-env: missing command to launch')
  process.exit(1)
}

// stdio is inherited: MCP speaks JSON-RPC over stdin/stdout, so this wrapper
// must never write to stdout itself.
// On Windows, `npx` is a .cmd shim that only runs through cmd.exe. The args
// come from the repo's own `.mcp.json`, never from user input.
const isWindows = process.platform === 'win32'
const child = spawn(
  isWindows ? 'cmd.exe' : command,
  isWindows ? ['/d', '/s', '/c', command, ...args] : args,
  { cwd: repoRoot, env: process.env, stdio: 'inherit' },
)

child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)))
child.on('error', (error) => {
  console.error(`mcp-with-env: ${error.message}`)
  process.exit(1)
})
