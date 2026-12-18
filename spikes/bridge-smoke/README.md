# bridge-smoke

Small MCP client scripts used to verify the supergateway → `dsh --profile cua-mcp` bridge. Not part of the normal plugin flow.

Install dependencies once: `npm install` in this directory (pins `supergateway@4.5.0` and `@modelcontextprotocol/client@2.2.0`).

- `smoke-client.mjs <url> <token-path>` — connects with the same SDK settings as DSH `mcp-client`; lists tools, calls `cua_get_api_reference`, reads `cua.getCapabilities()`, checks a marker across calls, counts visible apps.
- `call-cua.mjs <url> <token-path> <code-file> [image-dir]` — runs one `cua_run_code` program read from a text file and saves returned image blocks. Write any cua JS in the code file (`inspect(...)` prints).
- `idle-test.mjs <url> <token-path> <idle-seconds> [label]` — keeps one MCP session alive, sets a `globalThis` marker, sleeps, then reads it back.

The plugin keeps its state in `%DSH_HOME%\cua-sandbox`. After the plugin reports a ready sandbox, read the current run from its `current.json` and pass the IP/port plus `runs\<runId>\run\token.txt` to the scripts. The state file never contains the token.

```powershell
$stateDir = Join-Path $env:DSH_HOME 'cua-sandbox'
$state = Get-Content (Join-Path $stateDir 'current.json') -Raw | ConvertFrom-Json
$token = Join-Path $state.runRoot 'run\token.txt'
node .\smoke-client.mjs "http://$($state.ip):$($state.port)/mcp" $token
```

The original `guest-env/` DSH_HOME/token, `logs/`, and probe code files were deleted during sanitization; recreate temporary ones if you need a standalone (non-sandbox) experiment. Do not paste tokens or raw logs into shared docs. For Windows Sandbox testing, `current.json` is rewritten by every lifecycle action and `clean` removes old runs while keeping the stable sandbox identity.
