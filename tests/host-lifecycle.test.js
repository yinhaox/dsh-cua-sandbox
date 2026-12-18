import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { SandboxController } from '../plugin/sandbox.js'
import { apply, modelSummary } from '../plugin/index.js'

const WINDOWS_SANDBOX_DESCRIPTION = 'Use a Windows Sandbox with an isolated Windows desktop and a per-run shared workspace. When a task needs it, start the sandbox yourself with action "start" — do not ask the user. start is idempotent and waits for the sandbox CUA tools to connect. Once connected, call mcp__cua_sandbox__cua_get_api_reference, then use mcp__cua_sandbox__cua_run_code for desktop actions and for guest files or CLI work via its Node fs and child_process APIs. start/status show the current host and guest workspace paths only while this process owns a ready, running sandbox. status, stop, restart, clean, and reconnect manage the sandbox.'
const WINDOWS_SANDBOX_PARAMETERS = {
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
}

/**
 * Build the small Host surface this plugin uses. The fake MCP manager keeps
 * the real registration/disposer contract: duplicate names throw and removing
 * the registration removes its tools.
 */
function createHost() {
  const disposers = []
  const routes = new Map()
  const tools = new Map()
  const entries = new Map()
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler)
        return () => routes.delete(route.path)
      },
    },
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    mcpManager: {
      list() {
        return [...entries.values()]
      },
      register(name) {
        if (entries.has(name)) throw new Error(`server "${name}" is already registered`)
        entries.set(name, { name, status: { state: 'connected', toolCount: 3, connectedAt: Date.now() } })
        return () => entries.delete(name)
      },
    },
  }
  return { ctx, disposers, entries, tools, routes }
}

/**
 * @param {any} host fake Host.
 * @param {() => Record<string, any>} inspect snapshot factory.
 * @param {() => Promise<any>} readState state reader.
 */
async function boot(host, inspect, readState) {
  const originalRecover = SandboxController.prototype.recover
  let controller
  SandboxController.prototype.recover = function recoverStub() {
    controller = this
    return Promise.resolve({ adopted: false, stopped: false })
  }
  try {
    apply(host.ctx, { stateDir: host.root })
  } finally {
    SandboxController.prototype.recover = originalRecover
  }
  assert.ok(controller, 'apply must create and recover a controller')
  controller.inspect = async () => inspect()
  controller.readState = readState
  // Let the initial recovery reconciliation finish before a test changes state.
  await delay(30)
  return controller
}

test('stop during an in-flight reconnect never publishes the old MCP registration', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  let state = { status: 'stopped', runId: 'old-run', updatedAt: 'old', ownerInstanceId: 'not-this-instance' }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: state.status === 'ready',
      runtime: { ready: true },
      paths: { stateRoot: root },
      otherSandboxes: [],
    }),
    async () => state,
  )
  const tool = host.tools.get('windows_sandbox')
  const signal = new AbortController().signal

  state = { status: 'ready', runId: 'run-a', updatedAt: 'ready-a', ownerInstanceId: controller.instanceId }
  let releaseToken
  let tokenRead
  const tokenGate = new Promise(resolve => { releaseToken = resolve })
  const tokenStarted = new Promise(resolve => { tokenRead = resolve })
  controller.readToken = async () => {
    tokenRead()
    await tokenGate
    return 'test-token'
  }
  controller.begin = async (action) => {
    assert.equal(action, 'stop')
    state = { ...state, status: 'stopped', updatedAt: 'stopped-a' }
    return state
  }

  const reconnect = tool.execute({ action: 'reconnect' }, { signal })
  await tokenStarted
  const stopping = tool.execute({ action: 'stop' }, { signal })
  releaseToken()
  await Promise.all([reconnect, stopping])

  assert.equal(host.entries.has('cua_sandbox'), false)
  assert.equal(host.entries.size, 0)
})

test('plugin teardown waits for an in-flight token read and does not mount afterward', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  const state = { status: 'stopped', runId: null, updatedAt: 'old', ownerInstanceId: null }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: false,
      runtime: { ready: true },
      paths: { stateRoot: root },
      otherSandboxes: [],
    }),
    async () => state,
  )
  state.status = 'ready'
  state.runId = 'run-a'
  state.updatedAt = 'ready-a'
  state.ownerInstanceId = controller.instanceId
  let releaseToken
  let tokenRead
  const tokenGate = new Promise(resolve => { releaseToken = resolve })
  const tokenStarted = new Promise(resolve => { tokenRead = resolve })
  controller.readToken = async () => {
    tokenRead()
    await tokenGate
    return 'test-token'
  }
  controller.shutdown = async () => {}

  const tool = host.tools.get('windows_sandbox')
  const reconnect = tool.execute(
    { action: 'reconnect' },
    { signal: new AbortController().signal },
  )
  await tokenStarted
  const cleanup = host.disposers[host.disposers.length - 1]()
  const early = await Promise.race([
    cleanup.then(() => 'settled'),
    delay(80).then(() => 'waiting'),
  ])
  assert.equal(early, 'waiting')
  releaseToken()
  await cleanup
  await reconnect.catch(() => {})
  assert.equal(host.entries.size, 0)
})

test('a second reconnect is rejected while the first one is in flight', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  const state = { status: 'stopped', runId: null, updatedAt: 'old', ownerInstanceId: null }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: false,
      runtime: { ready: true },
      paths: { stateRoot: root },
      otherSandboxes: [],
    }),
    async () => state,
  )
  state.status = 'ready'
  state.runId = 'run-a'
  state.updatedAt = 'ready-a'
  state.ownerInstanceId = controller.instanceId
  let releaseToken
  const tokenGate = new Promise(resolve => { releaseToken = resolve })
  controller.readToken = async () => {
    await tokenGate
    return 'test-token'
  }
  const tool = host.tools.get('windows_sandbox')
  const signal = new AbortController().signal
  const first = tool.execute({ action: 'reconnect' }, { signal })
  await assert.rejects(
    tool.execute({ action: 'reconnect' }, { signal }),
    error => error?.code === 'BUSY',
  )
  releaseToken()
  await first
  assert.equal(host.entries.has('cua_sandbox'), true)
})

test('a reconnect does not accept the just-retired connected generation', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  const state = { status: 'stopped', runId: null, updatedAt: 'old', ownerInstanceId: null }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: state.status === 'ready',
      runtime: { ready: true },
      paths: { stateRoot: root },
      otherSandboxes: [],
    }),
    async () => state,
  )
  state.status = 'ready'
  state.runId = 'run-a'
  state.updatedAt = 'ready-a'
  state.ownerInstanceId = controller.instanceId
  controller.readToken = async () => 'test-token'

  const retired = { name: 'cua_sandbox', status: { state: 'connected', toolCount: 3, connectedAt: 1 } }
  host.entries.set('cua_sandbox', retired)
  // The real manager lets the replacement registration coexist with the old
  // runtime record until its async unmount finishes.
  host.ctx.mcpManager.register = () => () => {}
  const tool = host.tools.get('windows_sandbox')
  const pending = tool.execute(
    { action: 'reconnect' },
    { signal: new AbortController().signal },
  )
  const early = await Promise.race([
    pending.then(() => 'resolved'),
    delay(100).then(() => 'waiting'),
  ])
  assert.equal(early, 'waiting')
  host.entries.set('cua_sandbox', {
    name: 'cua_sandbox',
    status: { state: 'connected', toolCount: 3, connectedAt: Date.now() },
  })
  const answer = await pending
  assert.match(answer, /CUA tools: connected \(3\)/)
})

test('windows_sandbox reports workspace paths and gates the Node hint on connected MCP', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  let state = { status: 'stopped', runId: null, updatedAt: 'old', ownerInstanceId: null }
  const workspace = {
    hostPath: path.join(root, 'runs', 'run-a', 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: state.status === 'ready',
      runtime: { ready: true },
      paths: { stateRoot: root },
      workspace: state.status === 'ready' ? workspace : null,
      otherSandboxes: [],
    }),
    async () => state,
  )
  const tool = host.tools.get('windows_sandbox')
  assert.equal(tool.description.length, 620)
  assert.equal(tool.description, WINDOWS_SANDBOX_DESCRIPTION)
  assert.deepEqual(tool.parameters, WINDOWS_SANDBOX_PARAMETERS)
  const signal = new AbortController().signal
  state = { status: 'ready', runId: 'run-a', updatedAt: 'ready-a', ownerInstanceId: controller.instanceId }
  controller.readToken = async () => 'test-token'

  await tool.execute({ action: 'reconnect' }, { signal })
  const connected = await tool.execute({ action: 'status' }, { signal })
  const connectedLines = connected.split('\n')
  const cuaIndex = connectedLines.findIndex(line => line.startsWith('CUA tools: connected (3).'))
  const hostIndex = connectedLines.indexOf(`Workspace host: ${workspace.hostPath}`)
  const guestIndex = connectedLines.indexOf(`Workspace guest: ${workspace.guestPath}`)
  const hintIndex = connectedLines.findIndex(line => line.includes('Node fs and child_process'))
  const stopIndex = connectedLines.findIndex(line => line.startsWith('Call windows_sandbox action=stop'))
  assert.ok(cuaIndex >= 0)
  assert.ok(hostIndex > cuaIndex)
  assert.equal(guestIndex, hostIndex + 1)
  assert.ok(hintIndex > guestIndex)
  assert.ok(stopIndex > hintIndex)

  host.entries.get('cua_sandbox').status = { state: 'connecting' }
  const connecting = await tool.execute({ action: 'status' }, { signal })
  assert.match(connecting, /CUA tools: connecting/)
  assert.ok(connecting.includes(`Workspace host: ${workspace.hostPath}`))
  assert.ok(connecting.includes(`Workspace guest: ${workspace.guestPath}`))
  assert.equal(connecting.includes('Node fs and child_process'), false)

  host.entries.get('cua_sandbox').status = { state: 'failed', lastError: 'test connection failure' }
  const failed = await tool.execute({ action: 'status' }, { signal })
  assert.match(failed, /CUA tools: failed \(test connection failure\)/)
  assert.ok(failed.includes(`Workspace host: ${workspace.hostPath}`))
  assert.ok(failed.includes(`Workspace guest: ${workspace.guestPath}`))
  assert.equal(failed.includes('Node fs and child_process'), false)

  controller.begin = async (action) => {
    assert.equal(action, 'stop')
    state = { ...state, status: 'stopped', updatedAt: 'stopped-a', ownerInstanceId: null }
    return state
  }
  const stopped = await tool.execute({ action: 'stop' }, { signal })
  assert.match(stopped, /^Windows Sandbox: stopped/m)
  assert.equal(stopped.includes(workspace.hostPath), false)
  assert.equal(stopped.includes(workspace.guestPath), false)
  assert.equal(stopped.includes('Node fs and child_process'), false)
  assert.equal(stopped.includes('Workspace '), false)
})

test('modelSummary reads workspace only for ready snapshots and hints only when MCP is connected', () => {
  const workspace = {
    hostPath: path.join('workspace-root', 'run-a', 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  }
  const base = {
    sandboxId: 'test-sandbox',
    owner: {},
    operation: null,
    mcp: { state: 'connected', toolCount: 3 },
    workspace,
  }

  for (const status of ['starting', 'stopped', 'failed']) {
    const summary = modelSummary({ ...base, status })
    assert.equal(summary.includes(workspace.hostPath), false)
    assert.equal(summary.includes(workspace.guestPath), false)
    assert.equal(summary.includes('Workspace '), false)
  }

  const noWorkspace = modelSummary({ ...base, status: 'ready', workspace: null })
  assert.match(noWorkspace, /CUA tools: connected \(3\)/)
  assert.equal(noWorkspace.includes('Node fs and child_process'), false)
  assert.match(noWorkspace, /Call windows_sandbox action=stop/)

  for (const state of ['connecting', 'reconnecting', 'starting', 'failed', 'unmounted']) {
    const unconnected = modelSummary({ ...base, status: 'ready', mcp: { state } })
    assert.ok(unconnected.includes(`Workspace host: ${workspace.hostPath}`))
    assert.ok(unconnected.includes(`Workspace guest: ${workspace.guestPath}`))
    assert.equal(unconnected.includes('Node fs and child_process'), false)
  }
})

test('G-12 reconnect with a missing worker token reports mcp load-failed without registering tools', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-host-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const host = createHost()
  host.root = root
  let state = { status: 'stopped', runId: null, updatedAt: 'old', ownerInstanceId: null }
  const controller = await boot(
    host,
    () => ({
      status: state.status,
      sandboxId: 'test-sandbox',
      runId: state.runId,
      owner: { foreign: false },
      operation: null,
      lastError: null,
      listed: state.status === 'ready',
      runtime: { ready: true },
      paths: { stateRoot: root },
      otherSandboxes: [],
    }),
    async () => state,
  )
  let registerCalls = 0
  const originalRegister = host.ctx.mcpManager.register
  host.ctx.mcpManager.register = (...args) => {
    registerCalls += 1
    return originalRegister(...args)
  }
  state = {
    status: 'ready',
    runId: 'run-a',
    updatedAt: 'ready-a',
    ownerInstanceId: controller.instanceId,
  }
  controller.readToken = async () => undefined
  const tool = host.tools.get('windows_sandbox')
  const summary = await tool.execute({ action: 'reconnect' }, { signal: new AbortController().signal })
  assert.equal(registerCalls, 0)
  assert.equal(host.entries.size, 0)

  let snapshot
  const response = {
    statusCode: 0,
    setHeader() {},
    end(body) { snapshot = JSON.parse(body).value },
  }
  await host.routes.get('/cua-sandbox/status')({ method: 'GET' }, response)
  assert.equal(response.statusCode, 200)
  assert.equal(snapshot.mcp.state, 'load-failed')
  assert.match(snapshot.mcp.lastError, /token is missing/i)
  assert.match(summary, /CUA tools: load-failed/)
  assert.equal(summary.includes('connected'), false)
  assert.equal(modelSummary(snapshot).includes('connected'), false)
})
