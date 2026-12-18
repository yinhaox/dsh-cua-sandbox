// Smoke test for the DSH cua-mcp worker reached through a Streamable HTTP bridge.
// Uses the same @modelcontextprotocol/client version as DSH's mcp-client (2.2.0),
// with automatic version negotiation enabled as in DSH's mcp-client.
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const url = process.argv[2] ?? 'http://127.0.0.1:18123/mcp'
const tokenPath = process.argv[3] ?? new URL('./guest-env/token.txt', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const token = readFileSync(tokenPath, 'utf8').trim()
const startedAt = new Date().toISOString()

const client = new Client(
  { name: 'dsh-mcp-client-smoke', version: '0.0.1' },
  { capabilities: {}, versionNegotiation: { mode: 'auto' } },
)
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
})

/** @param {unknown} value */
function textOf(result) {
  if (!result || typeof result !== 'object') return ''
  const content = /** @type {{content?: Array<{type?: string, text?: string, mimeType?: string, data?: string}>}} */ (result).content
  if (!Array.isArray(content)) return JSON.stringify(result)
  return content.map((block) => {
    if (block.type === 'text') return block.text ?? ''
    if (block.type === 'image') return `[image ${block.mimeType ?? ''} ${(block.data ?? '').length} base64 chars]`
    return `[${block.type ?? 'unknown'} block]`
  }).join('\n')
}

/** @param {string} name @param {Record<string, unknown>} args */
async function call(name, args) {
  const t0 = Date.now()
  const result = await client.callTool({ name, arguments: args })
  const elapsed = Date.now() - t0
  const text = textOf(result)
  console.log(`\n=== ${name} (${elapsed} ms, isError=${result.isError === true}) ===`)
  console.log(text.length > 2500 ? `${text.slice(0, 2500)}\n... [${text.length} chars total]` : text)
  return { elapsed, text, isError: result.isError === true }
}

try {
  await client.connect(transport)
  console.log('=== connected ===')
  console.log('startedAt', startedAt)
  console.log('negotiatedProtocolVersion', client.getNegotiatedProtocolVersion())
  console.log('serverVersion', JSON.stringify(client.getServerVersion()))
  console.log('serverCapabilities', JSON.stringify(client.getServerCapabilities()))
  const instructions = client.getInstructions() ?? ''
  console.log('instructions', instructions.length > 800 ? `${instructions.slice(0, 800)}...` : instructions)
  console.log('transport.sessionId', transport.sessionId ?? '(none)')

  const tools = await client.listTools()
  console.log('\n=== tools ===')
  console.log(tools.tools.map((t) => `${t.name} (${t.description?.length ?? 0} chars description)`).join('\n'))
  const runCodeSchema = tools.tools.find((t) => t.name === 'cua_run_code')?.inputSchema
  console.log('cua_run_code required', JSON.stringify(runCodeSchema?.required))

  await call('cua_get_api_reference', {})
  await call('cua_run_code', {
    code: 'inspect(await cua.getCapabilities())',
    description: 'Query guest CUA capabilities',
  })
  await call('cua_run_code', {
    code: 'globalThis.__smokeMarker = 12345; inspect("marker set")',
    description: 'Set a REPL marker',
  })
  await call('cua_run_code', {
    code: 'inspect(globalThis.__smokeMarker)',
    description: 'Read the REPL marker in a later call',
  })
  await call('cua_run_code', {
    code: 'const apps = await cua.listApps(); inspect("visible apps: " + apps.length)',
    description: 'Count discovered applications',
  })
  console.log('\n=== smoke OK ===', new Date().toISOString())
} finally {
  await client.close().catch(() => {})
}
