// DFX-02 C-02a manual smoke for the real Windows Sandbox path.
// Run from the repository root; see docs/08-dfx-real-sandbox.md.
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { SandboxController } from '../../plugin/sandbox.js'

const execFile = promisify(execFileCallback)
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const RUNTIME_DIR = path.join(PROJECT_ROOT, 'runtime')
const SANDBOX_MODULE_URL = pathToFileURL(path.join(PROJECT_ROOT, 'plugin', 'sandbox.js')).href
const TEMP_PREFIX = 'dsh-cua-dfx-'
const DEFAULT_IDLE_MS = 60000
const MARKER = 'dfx02-smoke-marker'
const MARKER_FILE = 'dfx02-smoke-marker.txt'
const CLI_OUTPUT = 'dfx02-cli-ok'
const STOP_TIMEOUT_MS = 180000
const CLEAN_TIMEOUT_MS = 60000
const CLIENT_CLOSE_TIMEOUT_MS = 15000
const LOCK_RELEASE_TIMEOUT_MS = 15000
const REMOVE_TIMEOUT_MS = 30000
const CHILD_TIMEOUT_MS = 30000
const HOST_PROBE_TIMEOUT_MS = 20000
const MCP_CONNECT_TIMEOUT_MS = 180000
const MCP_CALL_TIMEOUT_MS = 180000

const SAFE_ERROR_CODES = new Set([
  'ABORTED',
  'BUSY',
  'BUSY_OTHER_HOST',
  'EACCES',
  'EEXIST',
  'ENOENT',
  'PLUGIN_DISPOSED',
  'RUNTIME_PREPARE_FAILED',
  'SANDBOX_RUNNING',
  'START_CLEANUP_FAILED',
  'START_FAILED',
  'START_STATE_FAILED',
  'STOP_FAILED',
  'TIMEOUT',
  'TOKEN_MISSING',
  'WSB_FAILED',
  'WSB_UNAVAILABLE',
])

class SmokeError extends Error {
  constructor(code) {
    super(code)
    this.name = 'SmokeError'
    this.code = code
  }
}

/**
 * Return a generic code without the original exception message.
 * @param {unknown} error thrown value.
 * @returns {string} generic error code.
 */
function errorLabel(error) {
  if (error instanceof SmokeError) return error.code
  const code = error !== null && typeof error === 'object' ? error.code : undefined
  if (typeof code === 'string' && SAFE_ERROR_CODES.has(code)) return code
  if (error !== null && typeof error === 'object' && error.name === 'AbortError') return 'ABORTED'
  return 'UNEXPECTED_ERROR'
}

/**
 * @template T
 * @param {Promise<T>} promise operation to bound.
 * @param {number} ms deadline.
 * @param {string} code generic timeout code.
 * @returns {Promise<T>} operation result.
 */
function withTimeout(promise, ms, code) {
  let timer
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new SmokeError(code)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * @param {string} stateDir candidate temporary state directory.
 * @returns {boolean} whether the directory is a guarded mkdtemp directory.
 */
function isSafeTempStateDir(stateDir) {
  const resolved = path.resolve(stateDir)
  const tempRoot = path.resolve(os.tmpdir())
  const relative = path.relative(tempRoot, resolved)
  if (relative === '' || path.isAbsolute(relative) || relative !== path.basename(resolved)) return false
  if (!path.basename(resolved).startsWith(TEMP_PREFIX)) return false
  const defaultStateDir = path.resolve(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'cua-sandbox')
  return resolved.toLowerCase() !== defaultStateDir.toLowerCase()
}

/**
 * @param {string[]} argv arguments after the script name.
 * @returns {{ idleMs: number, failAfter: string | null, selfTestCleanup: boolean }} parsed options.
 */
function parseOptions(argv) {
  const options = { idleMs: DEFAULT_IDLE_MS, failAfter: null, selfTestCleanup: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--self-test-cleanup') {
      options.selfTestCleanup = true
      continue
    }
    if (argument === '--idle-ms') {
      const value = argv[index + 1]
      index += 1
      if (value === undefined || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new SmokeError('USAGE_INVALID')
      }
      options.idleMs = Number(value)
      continue
    }
    if (argument === '--fail-after') {
      const value = argv[index + 1]
      index += 1
      if (value !== 'file') throw new SmokeError('USAGE_INVALID')
      options.failAfter = 'file'
      continue
    }
    throw new SmokeError('USAGE_INVALID')
  }
  return options
}

/**
 * @param {unknown} result MCP call result.
 * @returns {string} joined text blocks.
 */
function textOf(result) {
  if (result === null || typeof result !== 'object' || !Array.isArray(result.content)) return ''
  return result.content
    .filter(block => block?.type === 'text')
    .map(block => block.text ?? '')
    .join('\n')
}

/**
 * @param {string} text tool result text.
 * @returns {Record<string, any>} JSON object printed by inspect.
 */
function parseJsonOutput(text) {
  const raw = String(text).trim()
  try {
    return JSON.parse(raw)
  } catch {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1))
      } catch {
        // Fall through to the generic failure code.
      }
    }
    throw new SmokeError('CUA_OUTPUT_INVALID')
  }
}

/**
 * @param {Record<string, any>} state controller state for a ready run.
 * @returns {string} MCP endpoint for that run.
 */
function endpointFor(state) {
  return `http://${state.ip}:${state.port}/mcp`
}

/**
 * Connect the real MCP SDK client to a ready run.
 * @param {SandboxController} controller sandbox controller.
 * @param {Record<string, any>} state ready run state.
 * @returns {Promise<{ client: any, close: () => Promise<void> }>} connected client wrapper.
 */
async function openSession(controller, state) {
  const token = await controller.readToken(state)
  if (typeof token !== 'string' || token === '') throw new SmokeError('TOKEN_MISSING')
  const client = new Client(
    { name: 'dsh-cua-dfx-smoke', version: '0.0.1' },
    { capabilities: {}, versionNegotiation: { mode: 'auto' } },
  )
  const transport = new StreamableHTTPClientTransport(new URL(endpointFor(state)), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  let closed = false
  const close = async () => {
    if (closed) return
    await client.close()
    closed = true
  }
  try {
    await withTimeout(client.connect(transport), MCP_CONNECT_TIMEOUT_MS, 'MCP_CONNECT_TIMEOUT')
  } catch (error) {
    await withTimeout(client.close(), CLIENT_CLOSE_TIMEOUT_MS, 'CLIENT_CLOSE_TIMEOUT').catch(() => {})
    throw error instanceof SmokeError ? error : new SmokeError('MCP_CONNECT_FAILED')
  }
  return { client, close }
}

/**
 * @param {{ session: { close: () => Promise<void> } | null }} context smoke context.
 */
async function closeCurrentSession(context) {
  const session = context.session
  if (session === null) return
  await withTimeout(session.close(), CLIENT_CLOSE_TIMEOUT_MS, 'CLIENT_CLOSE_TIMEOUT')
  if (context.session === session) context.session = null
}

/**
 * @param {{ client: any }} session connected MCP client wrapper.
 * @param {string} code cua_run_code program.
 * @param {string} description program description.
 * @returns {Promise<string>} result text.
 */
async function callRunCode(session, code, description) {
  let result
  try {
    result = await withTimeout(
      session.client.callTool({ name: 'cua_run_code', arguments: { code, description } }),
      MCP_CALL_TIMEOUT_MS,
      'MCP_CALL_TIMEOUT',
    )
  } catch (error) {
    throw error instanceof SmokeError ? error : new SmokeError('MCP_CALL_FAILED')
  }
  if (result?.isError === true) throw new SmokeError('CUA_RUN_CODE_ERROR')
  return textOf(result)
}

/**
 * @param {SandboxController} controller sandbox controller.
 * @returns {Promise<Set<string>>} uncached `wsb list` environment ids.
 */
async function freshRunningIds(controller) {
  const result = await controller.wsb(['list'], { timeoutMs: 30000 })
  const environments = Array.isArray(result?.WindowsSandboxEnvironments) ? result.WindowsSandboxEnvironments : []
  return new Set(environments.map(item => item?.Id).filter(id => typeof id === 'string'))
}

const HOST_PROBE_SCRIPT = [
  "Add-Type -TypeDefinition @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class Dfx02HostProbe {',
  '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
  '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  public static string Read() {',
  '    POINT p;',
  '    bool ok = GetCursorPos(out p);',
  '    return (ok ? p.X + "," + p.Y : "NA,NA") + "," + GetForegroundWindow().ToInt64();',
  '  }',
  '}',
  "'@",
  '[Dfx02HostProbe]::Read()',
].join('\n')

/**
 * Read the host cursor and foreground window identity without changing either.
 * @returns {Promise<{ x: number, y: number, foreground: string }>} host probe values.
 */
async function readHostProbe() {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  let stdout
  try {
    const result = await execFile(
      powershell,
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', HOST_PROBE_SCRIPT],
      { timeout: HOST_PROBE_TIMEOUT_MS, windowsHide: true, maxBuffer: 65536 },
    )
    stdout = result.stdout
  } catch {
    throw new SmokeError('HOST_PROBE_FAILED')
  }
  const lines = String(stdout).trim().split(/\r?\n/).filter(line => line.trim() !== '')
  const parts = (lines.at(-1) ?? '').trim().split(',')
  if (parts.length !== 3 || !/^-?\d+$/.test(parts[0]) || !/^-?\d+$/.test(parts[1]) || !/^-?\d+$/.test(parts[2])) {
    throw new SmokeError('HOST_PROBE_FAILED')
  }
  return { x: Number(parts[0]), y: Number(parts[1]), foreground: parts[2] }
}

const S03_CODE = [
  'await (async () => {',
  "  const fs = await import('node:fs/promises')",
  "  const { execFile } = await import('node:child_process')",
  "  const { promisify } = await import('node:util')",
  '  const run = promisify(execFile)',
  `  const marker = '${MARKER}'`,
  `  await fs.writeFile('${MARKER_FILE}', marker, 'utf8')`,
  `  const readBack = await fs.readFile('${MARKER_FILE}', 'utf8')`,
  `  const { stdout } = await run(process.execPath, ['-e', 'process.stdout.write("${CLI_OUTPUT}")'], { windowsHide: true })`,
  '  inspect(JSON.stringify({ marker: readBack, cli: stdout }))',
  '})()',
].join('\n')

const S04_CODE = [
  'await (async () => {',
  "  const fs = await import('node:fs/promises')",
  '  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))',
  '  let win',
  '  for (let attempt = 0; attempt < 60 && !win; attempt += 1) {',
  '    const apps = await cua.listApps()',
  "    const info = apps.find(item => String(item.id).toLowerCase().includes('osk.exe'))",
  '    if (info) {',
  '      const candidate = await cua.getApp(info.id)',
  '      const windows = await candidate.getWindows()',
  '      const found = windows.find(item => item && item.windowId)',
  '      if (found) win = await candidate.getWindow(found.windowId)',
  '    }',
  '    if (!win) await sleep(500)',
  '  }',
  '  if (!win) { inspect(JSON.stringify({ windowFound: false })); return }',
  '  const tree = await win.getAccessibilityTree({ maxElements: 80, maxDepth: 6 })',
  '  const screenshot = await win.getScreenshot()',
  '  let screenshotBytes = 0',
  '  try { screenshotBytes = (await fs.stat(screenshot.path)).size } catch {}',
  '  const click = await win.click([30, 545], { relative: true })',
  '  const move = await win.mouseMove([40, 545], { relative: true })',
  '  inspect(JSON.stringify({',
  '    windowFound: true,',
  "    treeNonEmpty: typeof tree === 'string' && tree.trim().length > 0,",
  '    screenshotNonEmpty: Boolean(screenshot && screenshot.attachmentId && screenshot.path && screenshot.width > 0 && screenshot.height > 0 && screenshotBytes > 0),',
  '    clickDispatched: Boolean(click && click.dispatched === true),',
  '    hoverRoute: move && move.hoverRoute ? move.hoverRoute : null,',
  "    systemPointerMoved: move && typeof move.systemPointerMoved === 'boolean' ? move.systemPointerMoved : null,",
  '  }))',
  '})()',
].join('\n')

const LOCK_PROBE_CODE = [
  `const { SandboxController } = await import(${JSON.stringify(SANDBOX_MODULE_URL)})`,
  'const [stateDir, projectRoot, runtimeDir] = process.argv.slice(1)',
  'const controller = new SandboxController({ projectRoot, stateDir, runtimeDir })',
  'try {',
  "  await controller.begin('stop')",
  "  process.stdout.write('UNEXPECTED_STOP_SUCCESS')",
  '  process.exitCode = 2',
  '} catch (error) {',
  "  if (error && error.code === 'BUSY_OTHER_HOST') {",
  "    process.stdout.write('BUSY_OTHER_HOST')",
  '    process.exitCode = 0',
  '  } else {',
  "    process.stdout.write('STOP_PROBE_FAILED')",
  '    process.exitCode = 3',
  '  }',
  '}',
].join('\n')

/**
 * Run a separate Node process that attempts one stop against the locked state dir.
 * @param {{ controller: SandboxController, stateDir: string }} context smoke context.
 */
async function runLockProbe(context) {
  let result
  try {
    result = await execFile(
      process.execPath,
      ['--input-type=module', '-e', LOCK_PROBE_CODE, context.stateDir, PROJECT_ROOT, RUNTIME_DIR],
      { timeout: CHILD_TIMEOUT_MS, windowsHide: true, maxBuffer: 65536 },
    )
  } catch {
    throw new SmokeError('LOCK_PROBE_FAILED')
  }
  if (String(result.stdout).trim() !== 'BUSY_OTHER_HOST') throw new SmokeError('LOCK_PROBE_FAILED')
}

/**
 * Run the fixed cleanup order with injected operations.
 * @param {{
 *   sandboxId: string | undefined,
 *   closeClient: () => Promise<boolean>,
 *   releaseManualLock: () => Promise<boolean>,
 *   readRunning: () => Promise<Set<string>>,
 *   stop: () => Promise<unknown>,
 *   clean: () => Promise<unknown>,
 *   inspectCleaned: () => Promise<{ currentExists: boolean, runsExists: boolean, identityExists: boolean }>,
 *   removeStateDir: () => Promise<boolean>,
 * }} options cleanup operations.
 * @returns {Promise<Record<string, any>>} cleanup result booleans.
 */
async function performCleanup(options) {
  const result = {
    confirmed: false,
    noSandbox: false,
    clientClosed: false,
    lockReleased: false,
    listedBeforeStop: null,
    stopCalled: false,
    listedAfterStop: null,
    stopConfirmed: false,
    cleaned: false,
    currentRemoved: false,
    runsRemoved: false,
    identityRetained: false,
    stateDirRemoved: false,
  }

  try { result.clientClosed = (await options.closeClient()) === true } catch { result.clientClosed = false }
  try { result.lockReleased = (await options.releaseManualLock()) === true } catch { result.lockReleased = false }
  if (!result.lockReleased) return result

  if (options.sandboxId === undefined) {
    result.noSandbox = true
    try { result.stateDirRemoved = (await options.removeStateDir()) === true } catch { result.stateDirRemoved = false }
    result.confirmed = result.clientClosed && result.lockReleased && result.stateDirRemoved
    return result
  }

  let listed
  try {
    listed = await options.readRunning()
    result.listedBeforeStop = listed.has(options.sandboxId)
  } catch {
    return result
  }

  if (listed.has(options.sandboxId)) {
    result.stopCalled = true
    try {
      await options.stop()
    } catch {
      return result
    }
    try {
      listed = await options.readRunning()
      result.listedAfterStop = listed.has(options.sandboxId)
    } catch {
      return result
    }
  } else {
    result.listedAfterStop = false
  }
  if (result.listedAfterStop !== false) return result
  result.stopConfirmed = true

  try {
    await options.clean()
    result.cleaned = true
  } catch {
    return result
  }
  let files
  try {
    files = await options.inspectCleaned()
  } catch {
    return result
  }
  result.currentRemoved = files?.currentExists === false
  result.runsRemoved = files?.runsExists === false
  result.identityRetained = files?.identityExists === true
  if (!(result.currentRemoved && result.runsRemoved && result.identityRetained)) return result
  if (!result.clientClosed) return result
  try {
    result.stateDirRemoved = (await options.removeStateDir()) === true
  } catch {
    result.stateDirRemoved = false
  }
  result.confirmed = result.clientClosed
    && result.lockReleased
    && result.stopConfirmed
    && result.cleaned
    && result.currentRemoved
    && result.runsRemoved
    && result.identityRetained
    && result.stateDirRemoved
  return result
}

/**
 * @param {Record<string, any>} result cleanup result.
 */
function reportCleanup(result) {
  if (!result.confirmed) {
    console.log('CLEANUP_UNCONFIRMED')
    return
  }
  if (result.noSandbox === true) {
    console.log(`CLEANUP confirmed=true clientClosed=${result.clientClosed} lockReleased=${result.lockReleased} noSandbox=true stateDirRemoved=${result.stateDirRemoved}`)
    return
  }
  console.log(`CLEANUP confirmed=true clientClosed=${result.clientClosed} lockReleased=${result.lockReleased} listedBeforeStop=${result.listedBeforeStop} stopCalled=${result.stopCalled} stopConfirmed=${result.stopConfirmed} cleaned=${result.cleaned} identityRetained=${result.identityRetained} currentRemoved=${result.currentRemoved} runsRemoved=${result.runsRemoved} stateDirRemoved=${result.stateDirRemoved}`)
}

/**
 * Run the real single-controller smoke.
 * @param {{ idleMs: number, failAfter: string | null }} options parsed options.
 * @returns {Promise<number>} process exit code.
 */
async function runRealSmoke(options) {
  let rootDir
  try {
    rootDir = await mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX))
  } catch {
    console.log('S-01 ok=false error=UNEXPECTED_ERROR')
    return 1
  }
  const stateDir = path.resolve(rootDir)
  if (!isSafeTempStateDir(stateDir)) {
    await rm(stateDir, { recursive: true, force: true }).catch(() => {})
    console.log('S-01 ok=false error=STATE_DIR_GUARD')
    return 1
  }

  let controller
  try {
    controller = new SandboxController({ projectRoot: PROJECT_ROOT, stateDir, runtimeDir: RUNTIME_DIR })
    if (path.resolve(controller.stateRoot) !== stateDir) throw new SmokeError('STATE_DIR_GUARD')
  } catch (error) {
    await rm(stateDir, { recursive: true, force: true }).catch(() => {})
    console.log(`S-01 ok=false error=${errorLabel(error)}`)
    return 1
  }

  const context = {
    controller,
    stateDir,
    sandboxId: undefined,
    state: null,
    session: null,
    manualLockToken: undefined,
  }
  let currentStep = 'S-01'
  let stepStarted = Date.now()
  let recordedFailure = null
  let cleanupAttempted = false
  let cleanupResult = null

  const stepDone = (id, fields) => {
    console.log(`${id} ok=true${fields ? ` ${fields}` : ''} elapsedMs=${Date.now() - stepStarted}`)
  }
  const cleanupOptions = () => ({
    sandboxId: context.sandboxId,
    closeClient: async () => {
      const session = context.session
      if (session === null) return true
      try {
        await withTimeout(session.close(), CLIENT_CLOSE_TIMEOUT_MS, 'CLIENT_CLOSE_TIMEOUT')
        if (context.session === session) context.session = null
        return true
      } catch {
        return false
      }
    },
    releaseManualLock: async () => {
      if (context.manualLockToken === undefined) return true
      const token = context.manualLockToken
      try {
        await withTimeout(controller.releaseLock(token), LOCK_RELEASE_TIMEOUT_MS, 'LOCK_RELEASE_TIMEOUT')
        context.manualLockToken = undefined
        return true
      } catch {
        return false
      }
    },
    readRunning: () => freshRunningIds(controller),
    stop: () => withTimeout(controller.begin('stop'), STOP_TIMEOUT_MS, 'STOP_TIMEOUT'),
    clean: () => withTimeout(controller.begin('clean'), CLEAN_TIMEOUT_MS, 'CLEAN_TIMEOUT'),
    inspectCleaned: async () => ({
      currentExists: existsSync(path.join(stateDir, 'current.json')),
      runsExists: existsSync(path.join(stateDir, 'runs')),
      identityExists: existsSync(path.join(stateDir, 'identity.json')),
    }),
    removeStateDir: async () => {
      if (!isSafeTempStateDir(stateDir)) return false
      try {
        await withTimeout(rm(stateDir, { recursive: true, force: true }), REMOVE_TIMEOUT_MS, 'REMOVE_TIMEOUT')
      } catch {
        return false
      }
      return !existsSync(stateDir)
    },
  })

  try {
    currentStep = 'S-01'
    stepStarted = Date.now()
    if (controller.runtimeReady() !== true) throw new SmokeError('RUNTIME_NOT_READY')
    context.sandboxId = await controller.getSandboxId()
    const ready = await controller.begin('start')
    if (!ready || ready.status !== 'ready') throw new SmokeError('START_NOT_READY')
    if (ready.sandboxId !== context.sandboxId) throw new SmokeError('START_ID_MISMATCH')
    context.state = ready
    stepDone('S-01', 'runtimeReady=true ready=true')

    currentStep = 'S-02'
    stepStarted = Date.now()
    context.session = await openSession(controller, context.state)
    let toolList
    try {
      toolList = await context.session.client.listTools()
    } catch {
      throw new SmokeError('MCP_TOOL_LIST_FAILED')
    }
    const names = Array.isArray(toolList?.tools) ? toolList.tools.map(item => item?.name).sort() : []
    const expectedNames = ['cua_get_api_reference', 'cua_run_code', 'cua_reset'].sort()
    if (names.length !== expectedNames.length || names.some((name, index) => name !== expectedNames[index])) {
      throw new SmokeError('TOOL_LIST_MISMATCH')
    }
    stepDone('S-02', 'toolsExact=true')

    currentStep = 'S-03'
    stepStarted = Date.now()
    const s03Text = await callRunCode(context.session, S03_CODE, 'DFX S-03 guest marker file and read-only command')
    const s03 = parseJsonOutput(s03Text)
    if (s03?.marker !== MARKER || s03?.cli !== CLI_OUTPUT) throw new SmokeError('S03_OUTPUT_MISMATCH')
    const hostMarker = await readFile(path.join(context.state.runRoot, 'out', 'workspace', MARKER_FILE), 'utf8')
    if (hostMarker !== MARKER) throw new SmokeError('S03_HOST_MARKER_MISMATCH')
    stepDone('S-03', 'markerMatch=true cliOutput=true hostMarkerMatch=true')
    if (options.failAfter === 'file') {
      currentStep = 'S-12'
      throw new SmokeError('CONTROLLED_FAILURE')
    }

    currentStep = 'S-04'
    stepStarted = Date.now()
    const hostBefore = await readHostProbe()
    await controller.guestCommand(
      context.sandboxId,
      'ExistingLogin',
      'cmd /c start "" C:\\Windows\\System32\\osk.exe',
      'starting the on-screen keyboard for the DFX smoke',
    )
    const s04Text = await callRunCode(context.session, S04_CODE, 'DFX S-04 on-screen keyboard UIA screenshot and window-message input')
    const hostAfter = await readHostProbe()
    const s04 = parseJsonOutput(s04Text)
    if (s04?.windowFound !== true) throw new SmokeError('OSK_WINDOW_MISSING')
    if (s04?.treeNonEmpty !== true) throw new SmokeError('UIA_TREE_EMPTY')
    if (s04?.screenshotNonEmpty !== true) throw new SmokeError('SCREENSHOT_EMPTY')
    if (s04?.clickDispatched !== true) throw new SmokeError('CLICK_NOT_DISPATCHED')
    if (s04?.hoverRoute !== 'window-message') throw new SmokeError('MOUSE_ROUTE_MISMATCH')
    if (s04?.systemPointerMoved !== false) throw new SmokeError('SYSTEM_POINTER_MOVED')
    const hostCursorUnchanged = hostBefore.x === hostAfter.x && hostBefore.y === hostAfter.y
    const hostForegroundUnchanged = hostBefore.foreground === hostAfter.foreground
    if (!hostCursorUnchanged) throw new SmokeError('HOST_CURSOR_CHANGED')
    if (!hostForegroundUnchanged) throw new SmokeError('HOST_FOREGROUND_CHANGED')
    stepDone('S-04', `windowFound=true uiaTree=true screenshotNonEmpty=true clickDispatched=true hoverRouteWindowMessage=true systemPointerMoved=false hostCursorUnchanged=${hostCursorUnchanged} hostForegroundUnchanged=${hostForegroundUnchanged}`)

    currentStep = 'S-05'
    stepStarted = Date.now()
    await closeCurrentSession(context)
    context.session = await openSession(controller, context.state)
    const s05Text = await callRunCode(context.session, 'inspect("dfx02-s05-ok")', 'DFX S-05 clean reconnect call')
    if (!s05Text.includes('dfx02-s05-ok')) throw new SmokeError('S05_CALL_FAILED')
    stepDone('S-05', 'closed=true reconnected=true call=true')

    currentStep = 'S-06'
    stepStarted = Date.now()
    const invalidUrl = new URL(endpointFor(context.state))
    const invalidBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'dfx02-invalid', version: '0.0.1' },
      },
    })
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response
      try {
        response = await fetch(invalidUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            authorization: 'Bearer dfx02-invalid-token',
          },
          body: invalidBody,
          signal: AbortSignal.timeout(30000),
        })
      } catch {
        throw new SmokeError('INVALID_REQUEST_FAILED')
      }
      const status = response.status
      try {
        await response.arrayBuffer()
      } catch {
        // The status is all this step needs from the rejected request body.
      }
      if (status !== 401) throw new SmokeError('INVALID_TOKEN_NOT_REJECTED')
    }
    await closeCurrentSession(context)
    context.session = await openSession(controller, context.state)
    const s06Text = await callRunCode(context.session, 'inspect("dfx02-s06-ok")', 'DFX S-06 valid call after invalid tokens')
    if (!s06Text.includes('dfx02-s06-ok')) throw new SmokeError('S06_CALL_FAILED')
    stepDone('S-06', 'invalidRejected=true invalidRejectedTwice=true validConnected=true validCall=true')

    currentStep = 'S-07'
    stepStarted = Date.now()
    const idleStarted = Date.now()
    if (options.idleMs > 0) await delay(options.idleMs)
    let waitedMs = Date.now() - idleStarted
    while (waitedMs < options.idleMs) {
      await delay(options.idleMs - waitedMs)
      waitedMs = Date.now() - idleStarted
    }
    if (waitedMs < options.idleMs) throw new SmokeError('IDLE_NOT_REACHED')
    const s07Text = await callRunCode(context.session, 'inspect("dfx02-s07-ok")', 'DFX S-07 call after configured idle')
    if (!s07Text.includes('dfx02-s07-ok')) throw new SmokeError('S07_CALL_FAILED')
    stepDone('S-07', `idleMs=${options.idleMs} waitedMs=${waitedMs} idleMet=true`)

    currentStep = 'S-08'
    stepStarted = Date.now()
    const previousRunId = context.state.runId
    await closeCurrentSession(context)
    const restarted = await controller.begin('restart')
    if (!restarted || restarted.status !== 'ready') throw new SmokeError('RESTART_NOT_READY')
    if (restarted.runId === previousRunId) throw new SmokeError('RUN_ID_UNCHANGED')
    context.state = restarted
    context.session = await openSession(controller, context.state)
    const s08Text = await callRunCode(context.session, 'inspect("dfx02-s08-ok")', 'DFX S-08 call after restart')
    if (!s08Text.includes('dfx02-s08-ok')) throw new SmokeError('S08_CALL_FAILED')
    stepDone('S-08', 'runIdChanged=true reconnected=true call=true')

    currentStep = 'S-09'
    stepStarted = Date.now()
    let s09Error
    let s09Busy = false
    let s09StateReady = false
    let s09SandboxListed = false
    let s09LockReleased = false
    let lockAcquired = false
    try {
      const token = await controller.acquireLock('smoke')
      context.manualLockToken = token
      lockAcquired = true
      await runLockProbe(context)
      s09Busy = true
      const afterChild = await controller.readState()
      s09StateReady = afterChild?.status === 'ready' && afterChild?.runId === context.state.runId
      if (!s09StateReady) throw new SmokeError('S09_STATE_CHANGED')
      const listedAfterChild = await freshRunningIds(controller)
      s09SandboxListed = listedAfterChild.has(context.sandboxId)
      if (!s09SandboxListed) throw new SmokeError('S09_SANDBOX_NOT_LISTED')
    } catch (error) {
      s09Error = error
    } finally {
      if (context.manualLockToken !== undefined) {
        const token = context.manualLockToken
        try {
          await controller.releaseLock(token)
          context.manualLockToken = undefined
          s09LockReleased = true
        } catch (error) {
          s09Error = s09Error ?? error
        }
      } else if (!lockAcquired) {
        s09LockReleased = true
      }
    }
    if (s09Error) throw s09Error
    if (!s09LockReleased) throw new SmokeError('S09_LOCK_RELEASE_FAILED')
    stepDone('S-09', `busyOtherHost=${s09Busy} stateReady=${s09StateReady} sandboxListed=${s09SandboxListed} lockReleased=${s09LockReleased}`)

    currentStep = 'S-10'
    stepStarted = Date.now()
    cleanupAttempted = true
    cleanupResult = await performCleanup(cleanupOptions())
    if (!cleanupResult.confirmed) throw new SmokeError('CLEANUP_UNCONFIRMED')
    stepDone('S-10', `stopConfirmed=${cleanupResult.stopConfirmed} cleaned=${cleanupResult.cleaned} identityRetained=${cleanupResult.identityRetained} stateDirRemoved=${cleanupResult.stateDirRemoved}`)
  } catch (error) {
    recordedFailure = error
    console.log(`${currentStep} ok=false error=${errorLabel(error)}`)
  }

  if (!cleanupAttempted) {
    cleanupAttempted = true
    try {
      cleanupResult = await performCleanup(cleanupOptions())
    } catch {
      cleanupResult = null
    }
  }
  if (cleanupResult !== null && cleanupResult.confirmed) {
    reportCleanup(cleanupResult)
  } else {
    console.log('CLEANUP_UNCONFIRMED')
    cleanupResult = null
  }
  if (cleanupResult === null) {
    console.log('RESULT ok=false error=CLEANUP_UNCONFIRMED')
    return 1
  }
  if (recordedFailure !== null) {
    console.log(`RESULT ok=false error=${errorLabel(recordedFailure)}`)
    return 1
  }
  console.log('RESULT ok=true')
  return 0
}

/**
 * Drive the cleanup routine with in-memory doubles; no controller or sandbox is created.
 * @returns {Promise<number>} process exit code.
 */
async function runSelfTestCleanup() {
  try {
    {
      const calls = []
      let running = new Set(['synthetic-id'])
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => { calls.push('close'); return true },
        releaseManualLock: async () => { calls.push('release'); return true },
        readRunning: async () => { calls.push('list'); return new Set(running) },
        stop: async () => { calls.push('stop'); running = new Set() },
        clean: async () => { calls.push('clean') },
        inspectCleaned: async () => {
          calls.push('inspect')
          return { currentExists: false, runsExists: false, identityExists: true }
        },
        removeStateDir: async () => { calls.push('remove'); return true },
      })
      assert.equal(result.confirmed, true)
      assert.equal(result.stopCalled, true)
      assert.equal(result.stopConfirmed, true)
      assert.equal(result.cleaned, true)
      assert.equal(result.identityRetained, true)
      assert.equal(result.stateDirRemoved, true)
      assert.deepEqual(calls, ['close', 'release', 'list', 'stop', 'list', 'clean', 'inspect', 'remove'])
      reportCleanup(result)
      console.log('S-13 case=1 ok=true confirmed=true stopCalled=true cleanCalled=true removeCalled=true')
    }
    {
      const calls = []
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => { calls.push('close'); return true },
        releaseManualLock: async () => { calls.push('release'); return true },
        readRunning: async () => { calls.push('list'); return new Set() },
        stop: async () => { calls.push('stop') },
        clean: async () => { calls.push('clean') },
        inspectCleaned: async () => {
          calls.push('inspect')
          return { currentExists: false, runsExists: false, identityExists: true }
        },
        removeStateDir: async () => { calls.push('remove'); return true },
      })
      assert.equal(result.confirmed, true)
      assert.equal(result.stopCalled, false)
      assert.deepEqual(calls, ['close', 'release', 'list', 'clean', 'inspect', 'remove'])
      reportCleanup(result)
      console.log('S-13 case=2 ok=true confirmed=true stopCalled=false cleanCalled=true removeCalled=true')
    }
    {
      let stopCalls = 0
      let cleanCalls = 0
      let removeCalls = 0
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => true,
        releaseManualLock: async () => true,
        readRunning: async () => new Set(['synthetic-id']),
        stop: async () => { stopCalls += 1; throw new Error('synthetic stop failure') },
        clean: async () => { cleanCalls += 1 },
        inspectCleaned: async () => ({ currentExists: false, runsExists: false, identityExists: true }),
        removeStateDir: async () => { removeCalls += 1; return true },
      })
      assert.equal(result.confirmed, false)
      assert.equal(result.stopCalled, true)
      assert.equal(result.stopConfirmed, false)
      assert.equal(stopCalls, 1)
      assert.equal(cleanCalls, 0)
      assert.equal(removeCalls, 0)
      reportCleanup(result)
      console.log('S-13 case=3 ok=true confirmed=false cleanCalled=false removeCalled=false')
    }
    {
      let cleanCalls = 0
      let removeCalls = 0
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => true,
        releaseManualLock: async () => true,
        readRunning: async () => new Set(['synthetic-id']),
        stop: async () => {},
        clean: async () => { cleanCalls += 1 },
        inspectCleaned: async () => ({ currentExists: false, runsExists: false, identityExists: true }),
        removeStateDir: async () => { removeCalls += 1; return true },
      })
      assert.equal(result.confirmed, false)
      assert.equal(result.stopCalled, true)
      assert.equal(result.listedAfterStop, true)
      assert.equal(result.stopConfirmed, false)
      assert.equal(cleanCalls, 0)
      assert.equal(removeCalls, 0)
      reportCleanup(result)
      console.log('S-13 case=4 ok=true confirmed=false cleanCalled=false removeCalled=false')
    }
    {
      let stopCalls = 0
      let cleanCalls = 0
      let removeCalls = 0
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => true,
        releaseManualLock: async () => true,
        readRunning: async () => { throw new Error('synthetic list failure') },
        stop: async () => { stopCalls += 1 },
        clean: async () => { cleanCalls += 1 },
        inspectCleaned: async () => ({ currentExists: false, runsExists: false, identityExists: true }),
        removeStateDir: async () => { removeCalls += 1; return true },
      })
      assert.equal(result.confirmed, false)
      assert.equal(result.listedBeforeStop, null)
      assert.equal(result.stopCalled, false)
      assert.equal(stopCalls, 0)
      assert.equal(cleanCalls, 0)
      assert.equal(removeCalls, 0)
      reportCleanup(result)
      console.log('S-13 case=5 ok=true confirmed=false cleanCalled=false removeCalled=false')
    }
    {
      let listCalls = 0
      let cleanCalls = 0
      let removeCalls = 0
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => true,
        releaseManualLock: async () => true,
        readRunning: async () => {
          listCalls += 1
          if (listCalls === 1) return new Set(['synthetic-id'])
          throw new Error('synthetic list failure after stop')
        },
        stop: async () => {},
        clean: async () => { cleanCalls += 1 },
        inspectCleaned: async () => ({ currentExists: false, runsExists: false, identityExists: true }),
        removeStateDir: async () => { removeCalls += 1; return true },
      })
      assert.equal(result.confirmed, false)
      assert.equal(result.stopCalled, true)
      assert.equal(result.listedAfterStop, null)
      assert.equal(result.stopConfirmed, false)
      assert.equal(cleanCalls, 0)
      assert.equal(removeCalls, 0)
      reportCleanup(result)
      console.log('S-13 case=6 ok=true confirmed=false cleanCalled=false removeCalled=false')
    }
    {
      let removeCalls = 0
      let running = new Set(['synthetic-id'])
      const result = await performCleanup({
        sandboxId: 'synthetic-id',
        closeClient: async () => true,
        releaseManualLock: async () => true,
        readRunning: async () => new Set(running),
        stop: async () => { running = new Set() },
        clean: async () => { throw new Error('synthetic clean failure') },
        inspectCleaned: async () => ({ currentExists: true, runsExists: true, identityExists: true }),
        removeStateDir: async () => { removeCalls += 1; return true },
      })
      assert.equal(result.confirmed, false)
      assert.equal(result.stopConfirmed, true)
      assert.equal(result.cleaned, false)
      assert.equal(removeCalls, 0)
      reportCleanup(result)
      console.log('S-13 case=7 ok=true confirmed=false cleanCalled=true removeCalled=false')
    }
  } catch {
    console.log('S-13 ok=false error=SELF_TEST_FAILED')
    return 1
  }
  console.log('S-13 ok=true')
  return 0
}

async function main() {
  try {
    const options = parseOptions(process.argv.slice(2))
    if (options.selfTestCleanup) return await runSelfTestCleanup()
    return await runRealSmoke(options)
  } catch (error) {
    console.log(`RESULT ok=false error=${errorLabel(error)}`)
    return 1
  }
}

const exitCode = await main()
await new Promise(resolve => process.stdout.write('', resolve))
process.exit(exitCode)
