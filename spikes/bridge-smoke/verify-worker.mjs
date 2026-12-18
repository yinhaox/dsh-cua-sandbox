// Concise post-start verification of a running Windows Sandbox CUA worker.
// Usage: node verify-worker.mjs <mcp-url> <token-path>
// Uses the same MCP client SDK version/settings as DSH's mcp-client.
import { readFileSync } from 'node:fs'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [url, tokenPath] = process.argv.slice(2)
if (!url || !tokenPath) {
  console.error('usage: node verify-worker.mjs <mcp-url> <token-path>')
  process.exit(2)
}
const token = readFileSync(tokenPath, 'utf8').trim()
const client = new Client(
  { name: 'dsh-mcp-client-verify', version: '0.0.1' },
  { capabilities: {}, versionNegotiation: { mode: 'auto' } },
)
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
})

/** @param {unknown} result */
function textOf(result) {
  if (!result || typeof result !== 'object') return ''
  const content = /** @type {{content?: Array<{type?: string, text?: string}>}} */ (result).content
  if (!Array.isArray(content)) return ''
  return content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n')
}

let exitCode = 0
try {
  await client.connect(transport)
  console.log(`connected: protocol=${client.getNegotiatedProtocolVersion()} server=${client.getServerVersion()?.name ?? '?'} ${client.getServerVersion()?.version ?? ''}`)
  const expected = ['cua_get_api_reference', 'cua_run_code', 'cua_reset']
  const tools = (await client.listTools()).tools.map((t) => t.name)
  const missing = expected.filter((name) => !tools.includes(name))
  console.log(`tools: ${tools.length} [${tools.join(', ')}]`)
  if (missing.length) throw new Error(`missing tools: ${missing.join(', ')}`)

  const result = await client.callTool({
    name: 'cua_run_code',
    arguments: {
      code: 'inspect(JSON.stringify(await cua.getCapabilities()))',
      description: 'verify worker CUA capabilities',
    },
  })
  if (result.isError === true) throw new Error(textOf(result) || 'cua_run_code returned isError')
  let caps
  try { caps = JSON.parse(textOf(result).trim()) } catch { throw new Error('could not parse capabilities output: ' + textOf(result).slice(0, 200)) }
  console.log(`capabilities: platform=${caps.platform} sessionLocked=${String(caps.sessionLocked)} systemInput=${String(caps.systemInput)} accessibility=${String(caps.permissions?.accessibility)} screenRecording=${String(caps.permissions?.screenRecording)}`)
  if (caps.platform !== 'windows') throw new Error(`unexpected platform: ${String(caps.platform)}`)
  if (caps.sessionLocked !== false) throw new Error('the guest desktop session is locked or unknown')
  console.log('verify: PASS')
} catch (error) {
  exitCode = 1
  console.error('verify: FAIL')
  console.error(String(error))
} finally {
  await client.close().catch(() => {})
}
process.exit(exitCode)
