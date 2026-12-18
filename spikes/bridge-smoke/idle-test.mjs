// Long-idle state check through the bridge. Keeps one MCP client/session alive.
// Usage: node idle-test.mjs <url> <token-path> <idle-seconds> [label]
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const url = process.argv[2] ?? 'http://127.0.0.1:18123/mcp'
const tokenPath = process.argv[3] ?? './guest-env/token.txt'
const idleSeconds = Number(process.argv[4] ?? '360')
const label = process.argv[5] ?? 'idle'

const token = readFileSync(tokenPath, 'utf8').trim()
const client = new Client(
  { name: 'dsh-mcp-client-idle-test', version: '0.0.1' },
  { capabilities: {}, versionNegotiation: { mode: 'auto' } },
)
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
})

/** @param {string} code */
async function run(code) {
  const result = await client.callTool({
    name: 'cua_run_code',
    arguments: { code, description: `idle test: ${label}` },
  })
  const text = Array.isArray(result.content)
    ? result.content.map((b) => (b.type === 'text' ? b.text : `[${b.type}]`)).join('\n')
    : JSON.stringify(result)
  return { isError: result.isError === true, text }
}

try {
  await client.connect(transport)
  console.log(JSON.stringify({
    event: 'connected', label, at: new Date().toISOString(),
    protocol: client.getNegotiatedProtocolVersion(), sessionId: transport.sessionId ?? null,
  }))
  const set = await run(`globalThis.__idleMarker = "marker-${label}"; inspect("set")`)
  console.log(JSON.stringify({ event: 'set', label, at: new Date().toISOString(), ...set }))
  console.log(JSON.stringify({ event: 'sleeping', label, seconds: idleSeconds, at: new Date().toISOString() }))
  await new Promise((resolve) => setTimeout(resolve, idleSeconds * 1000))
  console.log(JSON.stringify({ event: 'woke', label, at: new Date().toISOString() }))
  const read = await run('inspect(globalThis.__idleMarker)')
  console.log(JSON.stringify({ event: 'read', label, at: new Date().toISOString(), ...read }))
  const caps = await run('inspect("alive:" + (await cua.getCapabilities()).sessionLocked)')
  console.log(JSON.stringify({ event: 'alive', label, at: new Date().toISOString(), ...caps }))
  console.log(JSON.stringify({
    event: 'result', label, passed: !read.isError && read.text.trim() === `marker-${label}`,
  }))
} catch (error) {
  console.error(JSON.stringify({ event: 'error', label, message: String(error), stack: error?.stack }))
  process.exitCode = 1
} finally {
  await client.close().catch(() => {})
}
