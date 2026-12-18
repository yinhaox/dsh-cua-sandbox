/**
 * DSH plugin host half: owns the Windows Sandbox lifecycle, its browser routes,
 * and the bridge from the sandbox worker into the Host MCP manager.
 */

import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { SandboxController, SandboxError, safeErrorText } from './sandbox.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'cua-sandbox'

/** Services required before this plugin takes ownership of the sandbox lifecycle. */
export const inject = ['tools', 'webServer', 'mcpManager']

const SERVER_NAME = 'cua_sandbox'
const STATUS_ROUTE = '/cua-sandbox/status'
const ACTION_ROUTE = '/cua-sandbox/action'
const CONTROL_TOOL = 'windows_sandbox'
const MCP_TOOLS = [
  `mcp__${SERVER_NAME}__cua_get_api_reference`,
  `mcp__${SERVER_NAME}__cua_run_code`,
  `mcp__${SERVER_NAME}__cua_reset`,
]
const ACTIONS = new Set(['start', 'stop', 'restart', 'clean'])

/**
 * Send one no-store JSON response for the plugin's browser routes.
 * @param {import('node:http').ServerResponse} res response owned by this handler.
 * @param {number} status HTTP status.
 * @param {unknown} payload JSON-serializable body.
 */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/**
 * Build one failure response body.
 * @param {unknown} error thrown value.
 * @returns {{ ok: false, error: { code: string, message: string } }} failure body.
 */
function failure(error) {
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string'
    ? error.code
    : 'CUA_SANDBOX_FAILED'
  return { ok: false, error: { code, message: safeErrorText(error) } }
}

/**
 * Read a bounded JSON request body.
 * @param {import('node:http').IncomingMessage} req request.
 * @returns {Promise<Record<string, unknown>>} parsed object.
 */
async function readJsonBody(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 16 * 1024) throw new SandboxError('BODY_TOO_LARGE', 'Request body is too large.')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new SandboxError('INVALID_JSON', 'Request body must be JSON.')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new SandboxError('INVALID_BODY', 'Request body must be a JSON object.')
  }
  return body
}

/**
 * Project the MCP manager's live view of our registered server to a safe,
 * bounded status object for the browser and the control tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host plugin context.
 * @param {string} serverName our manager server key.
 * @param {boolean} registered whether this plugin currently owns a registration.
 * @param {string | null} registrationError last registration failure.
 * @param {number} mountedSince epoch ms when the current registration was created.
 * @returns {Record<string, any>} client-safe MCP status.
 */
function mcpStatus(ctx, serverName, registered, registrationError, mountedSince) {
  if (registrationError !== null) return { state: 'load-failed', lastError: registrationError }
  if (!registered) return { state: 'unmounted' }
  let entry
  try {
    entry = ctx.mcpManager.list().find(item => item.name === serverName)
  } catch (error) {
    return { state: 'unavailable', lastError: safeErrorText(error) }
  }
  if (entry === undefined) return { state: registered ? 'starting' : 'unmounted' }
  const status = entry.status ?? {}
  const result = { state: typeof status.state === 'string' ? status.state : 'unknown' }
  if (typeof status.toolCount === 'number') result.toolCount = status.toolCount
  if (typeof status.connectedAt === 'number') result.connectedAt = status.connectedAt
  if (typeof status.attempt === 'number') result.attempt = status.attempt
  if (typeof status.maxAttempts === 'number') result.maxAttempts = status.maxAttempts
  if (typeof status.lastError === 'string') result.lastError = status.lastError
  if (typeof status.reason === 'string') result.reason = status.reason
  if (result.state === 'connected' && !(typeof status.connectedAt === 'number' && status.connectedAt >= mountedSince)) {
    // The manager can still expose the just-retired generation for a short
    // time. Its connected timestamp predates this registration, so it must not
    // be reported as readiness of the replacement connection.
    result.state = 'starting'
    delete result.toolCount
    delete result.connectedAt
  }
  return result
}

/**
 * Read an integer from raw plugin config, falling back when absent.
 * @param {Record<string, unknown>} config raw config.
 * @param {string} key config key.
 * @param {number} fallback default.
 * @param {number} min inclusive minimum.
 * @param {number} max inclusive maximum.
 * @returns {number} validated config value.
 */
function integerConfig(config, key, fallback, min, max) {
  const value = config[key] ?? fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`cua-sandbox: config.${key} must be an integer from ${min} to ${max}`)
  }
  return value
}

/**
 * Turn a snapshot into a compact text answer for the model-facing control tool.
 * @param {Record<string, any>} snapshot plugin snapshot.
 * @returns {string} plain-text state summary.
 */
export function modelSummary(snapshot) {
  const lines = [`Windows Sandbox: ${snapshot.status}`, `Sandbox ID: ${snapshot.sandboxId}`]
  if (snapshot.owner?.foreign) lines.push(`Owned by another DSH process (PID ${String(snapshot.owner.pid)}).`)
  if (snapshot.operation) lines.push(`Operation in progress: ${snapshot.operation.action} (${snapshot.operation.phase}).`)
  const mcpState = snapshot.mcp?.state
  if (snapshot.status === 'ready') {
    if (mcpState === 'connected') {
      const count = typeof snapshot.mcp.toolCount === 'number' ? snapshot.mcp.toolCount : 3
      lines.push(`CUA tools: connected (${count}). Call mcp__cua_sandbox__cua_get_api_reference first, then mcp__cua_sandbox__cua_run_code.`)
    } else if (mcpState === 'connecting' || mcpState === 'reconnecting' || mcpState === 'starting' || mcpState === undefined) {
      lines.push('CUA tools: connecting. Call windows_sandbox action=status again shortly, or action=reconnect to retry.')
    } else {
      const detail = typeof snapshot.mcp?.lastError === 'string' && snapshot.mcp.lastError !== ''
        ? ` (${snapshot.mcp.lastError})`
        : ''
      lines.push(`CUA tools: ${String(mcpState)}${detail}. Call windows_sandbox action=reconnect to retry.`)
    }
    if (snapshot.workspace) {
      lines.push(`Workspace host: ${snapshot.workspace.hostPath}`)
      lines.push(`Workspace guest: ${snapshot.workspace.guestPath}`)
      if (mcpState === 'connected') {
        lines.push('For guest files or CLI commands, use cua_run_code with Node fs and child_process; the guest workspace is its cwd.')
      }
    }
    if (mcpState === 'connected') {
      lines.push('Call windows_sandbox action=stop when the sandbox is no longer needed.')
    }
  } else if (snapshot.status === 'stopped') {
    lines.push('Call windows_sandbox action=start when an isolated Windows desktop is needed. start returns after the CUA tools are connected.')
  } else if (snapshot.status === 'failed') {
    if (typeof snapshot.lastError === 'string' && snapshot.lastError !== '') lines.push(`Last error: ${snapshot.lastError}`)
    lines.push('Call windows_sandbox action=start to retry.')
  } else if (snapshot.status === 'starting') {
    lines.push('The sandbox is starting. Call windows_sandbox action=status again shortly.')
  }
  if (typeof snapshot.lastError === 'string' && snapshot.lastError !== '' && snapshot.status !== 'failed') {
    lines.push(`Last error: ${snapshot.lastError}`)
  }
  return lines.join('\n')
}

/**
 * Register the sandbox manager, its HTTP routes, its control tool, and its MCP
 * lifecycle in the current DSH profile.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host plugin context.
 * @param {Record<string, any>} [rawConfig] row configuration.
 */
export function apply(ctx, rawConfig = {}) {
  const config = rawConfig ?? {}
  if (config.network !== undefined && config.network !== 'on' && config.network !== 'firewall') {
    throw new Error('cua-sandbox: config.network must be "on" or "firewall"')
  }
  for (const field of ['stateDir', 'runtimeDir', 'wsbPath', 'powershellPath']) {
    if (config[field] !== undefined && (typeof config[field] !== 'string' || config[field] === '')) {
      throw new Error(`cua-sandbox: config.${field} must be a non-empty string when set`)
    }
  }
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const defaultStateDir = path.join(process.env.DSH_HOME || path.join(process.env.USERPROFILE || '.', '.dsh'), 'cua-sandbox')
  const controller = new SandboxController({
    projectRoot,
    stateDir: config.stateDir ?? defaultStateDir,
    runtimeDir: config.runtimeDir,
    port: integerConfig(config, 'port', 8123, 1, 65535),
    memoryMB: integerConfig(config, 'memoryMB', 8192, 1024, 65536),
    network: config.network ?? 'on',
    sandboxTimeoutSec: integerConfig(config, 'sandboxTimeoutSec', 180, 10, 1800),
    workerTimeoutSec: integerConfig(config, 'workerTimeoutSec', 180, 10, 1800),
    prepareTimeoutSec: integerConfig(config, 'prepareTimeoutSec', 1200, 60, 7200),
    wsbPath: config.wsbPath,
    powershellPath: config.powershellPath,
    log: (level, message) => {
      const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info'
      try {
        ctx.logger?.[method]?.(`cua-sandbox: ${message}`)
      } catch {
        // Logging must never break sandbox cleanup.
      }
    },
  })
  const toolCallTimeoutMs = integerConfig(config, 'toolCallTimeoutMs', 600000, 1000, 3600000)
  const mcpReadyTimeoutMs = integerConfig(config, 'mcpReadyTimeoutMs', 240000, 10000, 600000)
  let mountedDispose
  let mountedKey
  let mountedSince = 0
  let mountError = null
  let disposed = false
  let reconnecting = false
  let stateGeneration = 0
  let reconcileTail = Promise.resolve()
  const backgroundTasks = new Set()

  /**
   * Keep a background task observable by teardown without creating an
   * unhandled promise when it rejects. The caller still owns error reporting.
   * @template T
   * @param {Promise<T>} task background task.
   * @returns {Promise<T>} the same task.
   */
  function track(task) {
    backgroundTasks.add(task)
    const forget = () => backgroundTasks.delete(task)
    task.then(forget, forget)
    return task
  }

  /**
   * Drop the manager registration for this plugin's MCP server.
   */
  function disposeMount() {
    const dispose = mountedDispose
    mountedDispose = undefined
    mountedKey = undefined
    mountedSince = 0
    mountError = null
    if (dispose === undefined) return
    try {
      dispose()
    } catch (error) {
      ctx.logger?.warn?.(`cua-sandbox: could not withdraw MCP tools: ${safeErrorText(error)}`)
    }
  }

  /**
   * Queue one reconciliation. Each request captures a state generation; a
   * request that becomes obsolete while awaiting disk or token reads exits
   * without publishing or clearing the registration owned by newer work.
   * @returns {Promise<void>} settles after this request has been considered.
   */
  function requestReconcile() {
    const revision = stateGeneration
    const run = reconcileTail.then(() => reconcileMount(revision))
    reconcileTail = run.then(() => undefined, () => undefined)
    return run.catch((error) => {
      if (!disposed) {
        mountError = safeErrorText(error)
        ctx.logger?.warn?.(`cua-sandbox: MCP reconciliation failed: ${mountError}`)
      }
    })
  }

  /**
   * Keep the MCP registration aligned with the latest ready sandbox state.
   * @param {number} revision state generation captured before queueing.
   */
  async function reconcileMount(revision) {
    const current = () => !disposed && revision === stateGeneration && controller.operation === null
    if (!current()) return
    let state
    try {
      state = await controller.readState()
    } catch (error) {
      if (current()) {
        disposeMount()
        mountError = safeErrorText(error)
      }
      return
    }
    if (!current()) return
    const canMount = state?.status === 'ready' && state.ownerInstanceId === controller.instanceId
    if (!canMount) {
      disposeMount()
      return
    }
    const key = `${String(state.runId)}|${String(state.ip)}|${String(state.port)}`
    if (mountedDispose !== undefined && mountedKey === key) {
      mountError = null
      return
    }
    if (mountedDispose !== undefined) disposeMount()
    try {
      const token = await controller.readToken(state)
      if (token === undefined) throw new SandboxError('TOKEN_MISSING', 'The worker token is missing from the current run.')
      if (!current()) return
      const latest = await controller.readState()
      const stillReady = latest?.status === 'ready'
        && latest?.ownerInstanceId === controller.instanceId
        && `${String(latest.runId)}|${String(latest.ip)}|${String(latest.port)}` === key
      if (!current() || !stillReady) return
      mountedSince = Date.now()
      mountedDispose = ctx.mcpManager.register(SERVER_NAME, {
        transport: 'streamable-http',
        url: `http://${state.ip}:${state.port}/mcp`,
        headers: { Authorization: `Bearer ${token}` },
        toolCallTimeoutMs,
        startupTimeoutMs: 180000,
        closeTimeoutMs: 5000,
        toolLoading: 'eager',
      })
      mountedKey = key
      mountError = null
    } catch (error) {
      if (!current()) return
      disposeMount()
      mountError = safeErrorText(error)
      ctx.logger?.warn?.(`cua-sandbox: could not register MCP tools: ${mountError}`)
    }
  }

  /**
   * Read a complete client-facing snapshot, including MCP registration state.
   * @returns {Promise<Record<string, any>>} status snapshot.
   */
  async function getStatus() {
    const snapshot = await controller.inspect()
    return {
      ...snapshot,
      serverName: SERVER_NAME,
      controlTool: CONTROL_TOOL,
      mcpTools: MCP_TOOLS,
      mcp: mcpStatus(ctx, SERVER_NAME, mountedDispose !== undefined, mountError, mountedSince),
    }
  }

  /**
   * Drop the current registration and rebuild it from the current run.
   * @returns {Promise<void>} settles after the replacement has been attempted.
   */
  async function reconnectMount() {
    if (disposed) throw new SandboxError('PLUGIN_DISPOSED', 'The Windows Sandbox plugin is shutting down.')
    if (controller.operation !== null) throw new SandboxError('BUSY', 'The Windows Sandbox is already processing an operation.')
    if (reconnecting) throw new SandboxError('BUSY', 'The Windows Sandbox tools are already reconnecting.')
    reconnecting = true
    try {
      stateGeneration += 1
      disposeMount()
      await requestReconcile()
    } finally {
      reconnecting = false
    }
  }

  /**
   * Wait for the manager to publish the connected tool generation so a model
   * tool result cannot advertise mcp__cua_sandbox__* before the next model step
   * can actually call them. Connection failures return immediately; automatic
   * reconnect states keep waiting until the configured budget expires.
   * @param {AbortSignal | undefined} signal caller cancellation.
   * @returns {Promise<Record<string, any>>} the last observed MCP view.
   */
  async function waitForMcpReady(signal) {
    const deadline = Date.now() + mcpReadyTimeoutMs
    let view = mcpStatus(ctx, SERVER_NAME, mountedDispose !== undefined, mountError, mountedSince)
    const transient = new Set(['connecting', 'reconnecting', 'starting'])
    while (!disposed && transient.has(view.state) && Date.now() < deadline) {
      await delay(400, undefined, { signal })
      view = mcpStatus(ctx, SERVER_NAME, mountedDispose !== undefined, mountError, mountedSince)
    }
    return view
  }

  /**
   * Handle completion of a controller action: update MCP registration before
   * the operation is considered finished for a waiting model tool.
   * @param {Promise<unknown>} done controller operation promise.
   */
  async function settleAction(done) {
    try {
      await done
    } finally {
      stateGeneration += 1
      await requestReconcile()
    }
  }

  /**
   * Record the start of a state mutation and withdraw tools that cannot remain
   * valid while the desktop is stopping or being replaced.
   * @param {string} action lifecycle action that successfully claimed the slot.
   */
  function actionStarted(action) {
    stateGeneration += 1
    if (action === 'stop' || action === 'restart' || action === 'clean') disposeMount()
  }

  /**
   * Start a background action for a browser request and return immediately.
   * @param {string} action chosen action.
   * @returns {Promise<Record<string, any>>} snapshot containing the new operation.
   */
  async function beginAction(action) {
    if (!ACTIONS.has(action)) throw new SandboxError('INVALID_ACTION', `Unknown sandbox action: ${String(action)}`)
    const done = controller.begin(action)
    actionStarted(action)
    void track(settleAction(done)).catch((error) => {
      ctx.logger?.warn?.(`cua-sandbox: UI ${action} action failed: ${safeErrorText(error)}`)
    })
    return getStatus()
  }

  /**
   * Begin a reconnect from the browser and return immediately. The browser
   * already polls status, so it must not hold one HTTP request for minutes.
   * @returns {Promise<Record<string, any>>} snapshot after withdrawing old tools.
   */
  async function beginReconnect() {
    if (disposed) throw new SandboxError('PLUGIN_DISPOSED', 'The Windows Sandbox plugin is shutting down.')
    if (controller.operation !== null) throw new SandboxError('BUSY', 'The Windows Sandbox is already processing an operation.')
    if (reconnecting) throw new SandboxError('BUSY', 'The Windows Sandbox tools are already reconnecting.')
    reconnecting = true
    stateGeneration += 1
    disposeMount()
    void track(requestReconcile()).then(() => { reconnecting = false }, () => { reconnecting = false })
    return getStatus()
  }

  /**
   * Run one action and wait for it; used by the model-facing control tool.
   * @param {'status' | 'reconnect' | 'start' | 'stop' | 'restart' | 'clean'} action action.
   * @returns {Promise<Record<string, any>>} completed snapshot.
   */
  async function runAction(action, signal) {
    if (action === 'status') return getStatus()
    if (action === 'reconnect') {
      await reconnectMount()
      await waitForMcpReady(signal)
      return getStatus()
    }
    if (!ACTIONS.has(action)) throw new SandboxError('INVALID_ACTION', `Unknown sandbox action: ${String(action)}`)
    const done = controller.begin(action)
    actionStarted(action)
    await settleAction(done)
    if (action === 'start' || action === 'restart') await waitForMcpReady(signal)
    return getStatus()
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STATUS_ROUTE,
    auth: 'required',
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('allow', 'GET')
        res.end()
        return
      }
      try {
        sendJson(res, 200, { ok: true, value: await getStatus() })
      } catch (error) {
        sendJson(res, 500, failure(error))
      }
    },
  }), `cua-sandbox: GET ${STATUS_ROUTE}`)

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ACTION_ROUTE,
    auth: 'required',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.setHeader('allow', 'POST')
        res.end()
        return
      }
      try {
        const body = await readJsonBody(req)
        const action = body.action
        if (typeof action !== 'string') throw new SandboxError('INVALID_ACTION', 'The body must include a string action.')
        const snapshot = action === 'reconnect'
          ? await beginReconnect()
          : await beginAction(action)
        sendJson(res, 202, { ok: true, value: snapshot })
      } catch (error) {
        const status = error?.code === 'BUSY' || error?.code === 'BUSY_OTHER_HOST'
          || error?.code === 'PLUGIN_DISPOSED' || error?.code === 'SANDBOX_RUNNING' ? 409 : 400
        let snapshot
        try {
          snapshot = await getStatus()
        } catch {
          snapshot = undefined
        }
        sendJson(res, status, { ...failure(error), ...(snapshot === undefined ? {} : { value: snapshot }) })
      }
    },
  }), `cua-sandbox: POST ${ACTION_ROUTE}`)

  ctx.effect(() => ctx.tools.register({
    name: CONTROL_TOOL,
    description: 'Use a Windows Sandbox with an isolated Windows desktop and a per-run shared workspace. When a task needs it, start the sandbox yourself with action "start" — do not ask the user. start is idempotent and waits for the sandbox CUA tools to connect. Once connected, call mcp__cua_sandbox__cua_get_api_reference, then use mcp__cua_sandbox__cua_run_code for desktop actions and for guest files or CLI work via its Node fs and child_process APIs. start/status show the current host and guest workspace paths only while this process owns a ready, running sandbox. status, stop, restart, clean, and reconnect manage the sandbox.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'start', 'stop', 'restart', 'clean', 'reconnect'],
          description: 'Lifecycle action. reconnect remounts the MCP connection to a ready worker.',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    host: 'independent',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = args !== null && typeof args === 'object' ? args.action : undefined
      if (typeof action !== 'string') throw new Error('windows_sandbox: action must be a string.')
      return modelSummary(await runAction(action, exec.signal))
    },
  }), `cua-sandbox: ${CONTROL_TOOL} tool`)

  ctx.effect(() => () => {
    disposed = true
    stateGeneration += 1
    disposeMount()
    return (async () => {
      let shutdownError
      try {
        await controller.shutdown()
      } catch (error) {
        shutdownError = error
      }
      // Let accepted actions finish their MCP reconciliation before returning.
      while (backgroundTasks.size > 0) await Promise.allSettled([...backgroundTasks])
      await Promise.allSettled([reconcileTail])
      if (shutdownError !== undefined) throw shutdownError
    })()
  }, 'cua-sandbox: lifecycle')

  void track((async () => {
    stateGeneration += 1
    try {
      const result = await controller.recover()
      if (disposed) return
      if (result.adopted) ctx.logger?.info?.('cua-sandbox: recovered the ready sandbox after a Host restart')
    } catch (error) {
      if (!disposed) {
        mountError = safeErrorText(error)
        ctx.logger?.warn?.(`cua-sandbox: recovery failed: ${mountError}`)
      }
    } finally {
      if (!disposed) {
        stateGeneration += 1
        await requestReconcile()
      }
    }
  })())
}
