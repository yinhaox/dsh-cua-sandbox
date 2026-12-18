// Call cua_run_code once through the sandboxed MCP worker and save returned images.
// Usage: node call-cua.mjs <url> <token-path> <code-file> [image-output-dir]
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const [url, tokenPath, codePath, imageDir = './shots'] = process.argv.slice(2)
if (!url || !tokenPath || !codePath) {
  console.error('usage: node call-cua.mjs <url> <token-path> <code-file> [image-output-dir]')
  process.exit(2)
}
const token = readFileSync(tokenPath, 'utf8').trim()
const code = readFileSync(codePath, 'utf8')
const client = new Client(
  { name: 'dsh-mcp-client-call-cua', version: '0.0.1' },
  { capabilities: {}, versionNegotiation: { mode: 'auto' } },
)
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
})

try {
  await client.connect(transport)
  console.log(JSON.stringify({ connected: true, protocol: client.getNegotiatedProtocolVersion(), sessionId: transport.sessionId ?? null }))
  await client.callTool({ name: 'cua_get_api_reference', arguments: {} })
  const t0 = Date.now()
  const result = await client.callTool({
    name: 'cua_run_code',
    arguments: { code, description: `probe ${basename(codePath)}`, timeoutMs: 120000 },
  })
  console.log(JSON.stringify({ elapsedMs: Date.now() - t0, isError: result.isError === true }))
  if (Array.isArray(result.content)) {
    let imageIndex = 0
    for (const block of result.content) {
      if (block.type === 'text') {
        console.log('--- text ---')
        console.log(block.text)
      } else if (block.type === 'image') {
        const ext = block.mimeType === 'image/jpeg' ? 'jpg' : (block.mimeType === 'image/webp' ? 'webp' : 'png')
        mkdirSync(imageDir, { recursive: true })
        const file = join(imageDir, `${basename(codePath, '.mjs')}-${imageIndex++}-${randomUUID().slice(0, 8)}.${ext}`)
        writeFileSync(file, Buffer.from(block.data, 'base64'))
        console.log(`--- image ${block.mimeType} ${block.data.length} base64 chars -> ${file}`)
      } else {
        console.log('--- other block', block.type)
      }
    }
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await client.close().catch(() => {})
}
