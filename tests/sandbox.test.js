import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  SandboxController,
  SandboxError,
  pidAlive,
  runProcess, safeErrorText,
} from '../plugin/sandbox.js'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * @param {import('node:test').TestContext} t test context.
 * @returns {Promise<{ controller: SandboxController, root: string }>} isolated controller.
 */
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-cua-sandbox-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const controller = new SandboxController({
    projectRoot: PROJECT_ROOT,
    stateDir: path.join(root, 'state'),
    runtimeDir: path.join(root, 'runtime'),
  })
  return { controller, root }
}

/**
 * @param {SandboxController} controller controller.
 * @param {string} [runId] run id.
 * @param {Record<string, any>} [overrides] persisted field overrides.
 * @returns {Promise<Record<string, any>>} ready state owned by the controller.
 */
async function writeReadyState(controller, runId = 'old-run', overrides = {}) {
  const sandboxId = await controller.getSandboxId()
  const runRoot = path.join(controller.runsRoot, runId)
  await mkdir(path.join(runRoot, 'run'), { recursive: true })
  await writeFile(path.join(runRoot, 'run', 'token.txt'), 'test-token', 'ascii')
  const now = new Date().toISOString()
  const state = {
    version: 2,
    sandboxId,
    status: 'ready',
    phase: 'ready',
    runId,
    runRoot,
    ownerPid: process.pid,
    ownerInstanceId: controller.instanceId,
    ip: '127.0.0.1',
    port: 8123,
    startedAt: now,
    readyAt: now,
    updatedAt: now,
    ...overrides,
  }
  await controller.saveState(state)
  return state
}

/**
 * Stub Windows Sandbox and guest interactions so a start can complete.
 * @param {SandboxController} controller controller.
 * @param {Set<string>} running mutable set of listed sandbox IDs.
 * @returns {Promise<{ calls: any[][], sandboxId: string }>} recorded wsb argument lists.
 */
async function stubGuestStart(controller, running) {
  const sandboxId = await controller.getSandboxId()
  const calls = []
  controller.listRunning = async () => new Set(running)
  controller.runtimeReady = () => true
  controller.openConnectProcess = async () => {}
  controller.waitForExistingLogin = async () => {}
  controller.healthy = async () => true
  controller.startNamedSandbox = async (id) => {
    running.add(id)
    return { Id: id }
  }
  controller.stopNamedSandbox = async (id) => {
    running.delete(id)
  }
  controller.wsb = async (args) => {
    calls.push(args)
    if (args[0] === 'ip') return { Networks: [{ IpV4Address: '127.0.0.1' }] }
    if (args[0] === 'exec') return { ExitCode: 0 }
    return undefined
  }
  return { calls, sandboxId }
}

test('named-pipe lock excludes another controller and ignores a stale JSON record', async (t) => {
  const { controller: first } = await fixture(t)
  const { controller: second } = await fixture(t)
  second.stateRoot = first.stateRoot
  second.lockFile = first.lockFile
  second.lockName = first.lockName
  await mkdir(first.stateRoot, { recursive: true })
  await writeFile(first.lockFile, '{ this is not a live lock', 'utf8')

  const token = await first.acquireLock('start')
  await assert.rejects(
    second.acquireLock('start'),
    error => error instanceof SandboxError && error.code === 'BUSY_OTHER_HOST',
  )
  await first.releaseLock(token)

  const secondToken = await second.acquireLock('stop')
  await second.releaseLock(secondToken)
})

test('recovery reads state under the lock and does not overwrite a newer ready run', async (t) => {
  const { controller } = await fixture(t)
  const sandboxId = await controller.getSandboxId()
  await controller.saveState({
    version: 2,
    sandboxId,
    status: 'ready',
    phase: 'ready',
    runId: 'old-run',
    ownerPid: null,
    ownerInstanceId: null,
    ip: null,
    port: 8123,
    startedAt: new Date().toISOString(),
    readyAt: new Date().toISOString(),
  })
  const fresh = await writeReadyState(controller, 'fresh-run')

  // Restore the older file until recovery is paused at its lock acquisition.
  // A stale pre-lock snapshot would have seen old-run and then overwrite fresh.
  await controller.saveState({
    version: 2,
    sandboxId,
    status: 'ready',
    phase: 'ready',
    runId: 'old-run',
    ownerPid: null,
    ownerInstanceId: null,
    ip: null,
    port: 8123,
    startedAt: new Date().toISOString(),
    readyAt: new Date().toISOString(),
  })
  controller.listRunning = async () => new Set([sandboxId])
  controller.healthy = async () => true

  let release
  let reached
  const gate = new Promise(resolve => { release = resolve })
  const atLock = new Promise(resolve => { reached = resolve })
  const realWithLock = controller.withLock.bind(controller)
  controller.withLock = async (action, operation) => {
    reached()
    await gate
    return realWithLock(action, operation)
  }

  const recovering = controller.recover()
  await atLock
  await controller.saveState(fresh)
  release()
  const outcome = await recovering

  const after = await controller.readState()
  assert.equal(outcome.stopped, false)
  assert.equal(after.status, 'ready')
  assert.equal(after.runId, 'fresh-run')
  assert.equal(after.ownerInstanceId, controller.instanceId)
})

test('a failed start after stopping the old sandbox persists failed instead of ready', async (t) => {
  const { controller } = await fixture(t)
  const old = await writeReadyState(controller, 'old-run')
  const running = new Set([old.sandboxId])
  controller.listRunning = async () => new Set(running)
  controller.stopNamedSandbox = async (id) => { running.delete(id) }
  controller.healthy = async () => false
  controller.prepareRuntime = async () => {
    throw new SandboxError('RUNTIME_PREPARE_FAILED', 'test preparation failure')
  }

  await assert.rejects(controller.begin('start'), error => error.code === 'RUNTIME_PREPARE_FAILED')
  const after = await controller.readState()
  assert.equal(after.status, 'failed')
  assert.equal(after.ownerPid, null)
  assert.match(after.error, /test preparation failure/)
  assert.notEqual(after.runId, 'old-run')
})

test('unconfirmed failure cleanup keeps the owner and records cleanupError', async (t) => {
  const { controller } = await fixture(t)
  const old = await writeReadyState(controller, 'old-run')
  controller.listRunning = async () => new Set([old.sandboxId])
  controller.stopNamedSandbox = async () => {
    throw new SandboxError('STOP_FAILED', 'test stop failure')
  }
  controller.healthy = async () => false

  await assert.rejects(controller.begin('start'), error => error.code === 'START_CLEANUP_FAILED')
  const after = await controller.readState()
  assert.equal(after.status, 'failed')
  assert.equal(after.ownerPid, process.pid)
  assert.equal(after.ownerInstanceId, controller.instanceId)
  assert.match(after.cleanupError, /test stop failure/)
})

test('inspect reports corrupt state and clean can still remove it', async (t) => {
  const { controller } = await fixture(t)
  const sandboxId = await controller.getSandboxId()
  await mkdir(controller.stateRoot, { recursive: true })
  await writeFile(controller.stateFile, '{ broken json', 'utf8')
  controller.listRunning = async () => new Set()

  const before = await controller.inspect()
  assert.equal(before.status, 'failed')
  assert.match(before.stateError, /not valid JSON/)

  const cleaned = await controller.begin('clean')
  assert.equal(cleaned.status, 'stopped')
  await assert.rejects(readFile(controller.stateFile, 'utf8'), { code: 'ENOENT' })
  assert.equal((await controller.getSandboxId()), sandboxId)
})

test('shutdown after clean does not recreate the removed state file', async (t) => {
  const { controller } = await fixture(t)
  const sandboxId = await controller.getSandboxId()
  controller.listRunning = async () => new Set()
  await controller.begin('clean')
  await controller.shutdown()
  await assert.rejects(readFile(controller.stateFile, 'utf8'), { code: 'ENOENT' })
  assert.equal(await controller.getSandboxId(), sandboxId)
})

test('shutdown waits for an admitted recovery operation', async (t) => {
  const { controller } = await fixture(t)
  await controller.getSandboxId()
  controller.listRunning = async () => new Set()
  controller.healthy = async () => false
  let release, reached
  const gate = new Promise(resolve => { release = resolve })
  const atLock = new Promise(resolve => { reached = resolve })
  const realWithLock = controller.withLock.bind(controller)
  controller.withLock = async (action, operation) => {
    reached()
    await gate
    return realWithLock(action, operation)
  }

  const recovering = controller.recover()
  await atLock
  const shuttingDown = controller.shutdown()
  const early = await Promise.race([
    shuttingDown.then(() => 'settled'),
    delay(100).then(() => 'waiting'),
  ])
  assert.equal(early, 'waiting')
  release()
  await recovering.catch(() => {})
  await shuttingDown
  assert.equal(controller.operation, null)
})

test('runProcess timeout waits for its child to stop', async (t) => {
  const { root } = await fixture(t)
  const script = path.join(root, 'child.mjs')
  const pidFile = path.join(root, 'child.pid')
  await writeFile(script, [
    "import { writeFileSync } from 'node:fs'",
    'writeFileSync(process.argv[2], String(process.pid))',
    'setInterval(() => {}, 1000)',
  ].join('\n'), 'utf8')

  await assert.rejects(
    runProcess(process.execPath, [script, pidFile], { timeoutMs: 300 }),
    error => error instanceof SandboxError && error.code === 'TIMEOUT',
  )
  const childPid = Number(await readFile(pidFile, 'utf8'))
  assert.equal(pidAlive(childPid), false)
})

test('runProcess timeout does not wait for an orphaned grandchild holding stdout', async (t) => {
  const { root } = await fixture(t)
  const script = path.join(root, 'spawn-grandchild.mjs')
  const ownPidFile = path.join(root, 'own.pid')
  const grandchildPidFile = path.join(root, 'grandchild.pid')
  await writeFile(script, [
    "import { spawn } from 'node:child_process'",
    "import { writeFileSync } from 'node:fs'",
    "if (process.argv[2] === 'grand') {",
    '  writeFileSync(process.argv[3], String(process.pid))',
    '  setInterval(() => {}, 1000)',
    '} else {',
    "  const grandchild = spawn(process.execPath, [process.argv[1], 'grand', process.argv[3]], { stdio: 'inherit', detached: true })",
    '  grandchild.unref()',
    '  writeFileSync(process.argv[2], String(process.pid))',
    '  setTimeout(() => process.exit(0), 50)',
    '}',
  ].join('\n'), 'utf8')

  const running = runProcess(
    process.execPath,
    [script, ownPidFile, grandchildPidFile],
    { timeoutMs: 600 },
  )
  let grandchildPid
  for (let attempt = 0; attempt < 40 && grandchildPid === undefined; attempt += 1) {
    try {
      grandchildPid = Number(await readFile(grandchildPidFile, 'utf8'))
    } catch {
      await delay(25)
    }
  }
  assert.ok(grandchildPid > 0, 'grandchild must start during the test')
  t.after(() => {
    try { process.kill(grandchildPid) } catch (error) { void error }
  })
  const startedAt = Date.now()
  await assert.rejects(running, error => error instanceof SandboxError && error.code === 'TIMEOUT')
  assert.ok(Date.now() - startedAt < 1500, 'timeout must not wait for the grandchild to exit')
})

test('runtimeReady rejects an outdated worker manifest', async (t) => {
  const { controller } = await fixture(t)
  const files = [
    ['node.exe'],
    ['node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'],
    ['node_modules', '@deepseek-ai', 'dsh-cua-windows', 'native', 'bin', 'win-x64', 'dsh-cua-windows.exe'],
    ['node_modules', 'supergateway', 'dist', 'index.js'],
  ]
  for (const parts of files) {
    const file = path.join(controller.runtimeDir, ...parts)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, 'test fixture', 'utf8')
  }
  const marker = path.join(controller.runtimeDir, 'worker-runtime.json')
  await writeFile(marker, `\uFEFF${JSON.stringify({
    schemaVersion: 1,
    node: process.version,
    dsh: '0.3.0-rc.3',
    supergateway: '4.5.0',
  })}`, 'utf8')
  assert.equal(controller.runtimeReady(), true)

  await writeFile(marker, JSON.stringify({
    schemaVersion: 1,
    node: process.version,
    dsh: '0.2.0',
    supergateway: '4.5.0',
  }), 'utf8')
  assert.equal(controller.runtimeReady(), false)
})

test('inspect publishes workspace for a final ready owned listed run without touching the filesystem', async (t) => {
  const { controller } = await fixture(t)
  const state = await writeReadyState(controller, 'run-a')
  controller.listRunning = async () => new Set([state.sandboxId])
  const expected = {
    hostPath: path.join(state.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  }

  let snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.listed, true)
  assert.equal(snapshot.owner.ownedByThisProcess, true)
  assert.deepEqual(snapshot.workspace, expected)
  assert.equal(existsSync(path.join(state.runRoot, 'out')), false)

  await controller.saveState({
    ...state,
    runRoot: `${controller.runsRoot}${path.sep}run-a${path.sep}..${path.sep}run-a${path.sep}`,
  })
  snapshot = await controller.inspect()
  assert.deepEqual(snapshot.workspace, expected)

  if (process.platform === 'win32') {
    await controller.saveState({ ...state, runRoot: path.join(controller.runsRoot, 'RUN-A') })
    snapshot = await controller.inspect()
    assert.ok(snapshot.workspace)
    assert.equal(snapshot.workspace.hostPath.toLowerCase(), expected.hostPath.toLowerCase())
    assert.equal(snapshot.workspace.guestPath, expected.guestPath)
  }

  const ghostRunRoot = path.join(controller.runsRoot, 'ghost-run')
  await controller.saveState({ ...state, runId: 'ghost-run', runRoot: ghostRunRoot })
  snapshot = await controller.inspect()
  assert.deepEqual(snapshot.workspace, {
    hostPath: path.join(ghostRunRoot, 'out', 'workspace'),
    guestPath: expected.guestPath,
  })
  assert.equal(existsSync(ghostRunRoot), false)
})

test('inspect withholds workspace unless the run is ready, listed, available, owned, and idle', async (t) => {
  const { controller } = await fixture(t)
  let running = new Set()
  controller.listRunning = async () => new Set(running)

  let state = await writeReadyState(controller, 'run-a', { status: 'stopped', ownerPid: null, ownerInstanceId: null })
  running = new Set([state.sandboxId])
  let snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'stopped')
  assert.equal(snapshot.workspace, null)

  state = await writeReadyState(controller, 'run-a', { status: 'failed', error: 'test failure' })
  snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'failed')
  assert.equal(snapshot.workspace, null)

  state = await writeReadyState(controller, 'run-a')
  running = new Set()
  snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'stopped')
  assert.equal(snapshot.listed, false)
  assert.equal(snapshot.workspace, null)

  running = new Set([state.sandboxId])
  snapshot = await controller.inspect()
  assert.ok(snapshot.workspace)

  await writeReadyState(controller, 'run-a', { ownerInstanceId: 'other-instance', ownerPid: null })
  snapshot = await controller.inspect()
  assert.equal(snapshot.owner.ownedByThisProcess, false)
  assert.equal(snapshot.workspace, null)

  await writeReadyState(controller, 'run-a', { ownerInstanceId: 'other-instance', ownerPid: process.ppid })
  snapshot = await controller.inspect()
  assert.equal(snapshot.owner.foreign, true)
  assert.equal(snapshot.workspace, null)

  await writeReadyState(controller, 'run-a')
  for (const action of ['start', 'stop', 'restart', 'clean', 'recover']) {
    controller.operation = { action, phase: 'test', startedAt: new Date().toISOString() }
    snapshot = await controller.inspect()
    assert.equal(snapshot.operation.action, action)
    assert.equal(snapshot.workspace, null)
  }
  controller.operation = null
  snapshot = await controller.inspect()
  assert.ok(snapshot.workspace)

  controller.listRunning = async () => { throw new SandboxError('WSB_UNAVAILABLE', 'test unavailable') }
  snapshot = await controller.inspect()
  assert.equal(snapshot.wsbAvailable, false)
  assert.equal(snapshot.workspace, null)
})

test('inspect rejects invalid run identities without rewriting persisted state', async (t) => {
  const { controller } = await fixture(t)
  const sandboxId = await controller.getSandboxId()
  controller.listRunning = async () => new Set([sandboxId])
  const cases = [
    ['missing runRoot', { runRoot: undefined }],
    ['relative runRoot', { runRoot: path.join('relative', 'run-a') }],
    ['outside runRoot', { runRoot: path.join(controller.runsRoot, '..', 'outside', 'run-a') }],
    ['mismatched runRoot', { runRoot: path.join(controller.runsRoot, 'run-b') }],
    ['empty runId', { runId: '', runRoot: controller.runsRoot }],
    ['dot runId', { runId: '.', runRoot: controller.runsRoot }],
    ['parent runId', { runId: '..', runRoot: controller.stateRoot }],
    ['separator runId', { runId: `nested${path.sep}run-a`, runRoot: path.join(controller.runsRoot, 'nested', 'run-a') }],
    ['absolute runId', { runId: path.resolve(controller.runsRoot, 'run-b'), runRoot: path.resolve(controller.runsRoot, 'run-b') }],
  ]
  for (const [label, overrides] of cases) {
    await writeReadyState(controller, 'run-a', overrides)
    const before = await controller.readState()
    if (label === 'missing runRoot') assert.equal(Object.hasOwn(before, 'runRoot'), false)
    const snapshot = await controller.inspect()
    const after = await controller.readState()
    assert.equal(snapshot.workspace, null, label)
    assert.deepEqual(after, before, `${label} leaves state unchanged`)
  }
})

test('inspect rejects run ids Windows normalizes or reserves as device names', async (t) => {
  const { controller } = await fixture(t)
  const sandboxId = await controller.getSandboxId()
  controller.listRunning = async () => new Set([sandboxId])
  const unsafeRunIds = [
    '.. ',
    'run-a ',
    'run-a.',
    '...',
    ' . ',
    'CON',
    'con.txt',
    'NUL',
    'PRN.log',
    'AUX',
    'COM1',
    'lpt9.log',
  ]
  for (const runId of unsafeRunIds) {
    await writeReadyState(controller, 'run-a', {
      runId,
      runRoot: path.join(controller.runsRoot, runId),
    })
    const snapshot = await controller.inspect()
    assert.equal(snapshot.workspace, null, JSON.stringify(runId))
  }

  const generatedRunId = '20261217214500-a1b2c3'
  const generatedState = await writeReadyState(controller, generatedRunId)
  const snapshot = await controller.inspect()
  assert.deepEqual(snapshot.workspace, {
    hostPath: path.join(generatedState.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  })
})

test('recover claims a ready run before publishing its workspace', async (t) => {
  const { controller } = await fixture(t)
  const state = await writeReadyState(controller, 'run-a', { ownerPid: null, ownerInstanceId: null })
  controller.listRunning = async () => new Set([state.sandboxId])
  controller.healthy = async () => true

  let snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.owner.ownedByThisProcess, false)
  assert.equal(snapshot.workspace, null)

  const outcome = await controller.recover()
  assert.deepEqual(outcome, { adopted: true, stopped: false })

  snapshot = await controller.inspect()
  assert.equal(snapshot.owner.ownedByThisProcess, true)
  assert.deepEqual(snapshot.workspace, {
    hostPath: path.join(state.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  })
})

test('inspect retries when a stop starts and completes while it awaits the running list', async (t) => {
  const { controller } = await fixture(t)
  const state = await writeReadyState(controller, 'run-a')
  const running = new Set([state.sandboxId])
  controller.stopNamedSandbox = async (id) => {
    running.delete(id)
  }
  let isFirstList = true
  let listEntered
  let releaseList
  const atList = new Promise(resolve => { listEntered = resolve })
  const listGate = new Promise(resolve => { releaseList = resolve })
  controller.listRunning = async () => {
    if (isFirstList) {
      isFirstList = false
      listEntered()
      await listGate
      return new Set([state.sandboxId])
    }
    return new Set(running)
  }

  const inspecting = controller.inspect()
  await atList
  await controller.begin('stop')
  assert.equal((await controller.readState()).status, 'stopped')
  releaseList()
  const snapshot = await inspecting
  assert.equal(snapshot.status, 'stopped')
  assert.equal(snapshot.listed, false)
  assert.equal(snapshot.owner.ownedByThisProcess, false)
  assert.equal(snapshot.workspace, null)
})

test('start uses the shared guest out root for shares and the worker and reuses a healthy run', async (t) => {
  const { controller } = await fixture(t)
  const running = new Set()
  const { calls } = await stubGuestStart(controller, running)

  const state = await controller.begin('start')
  assert.equal(state.status, 'ready')
  assert.equal(state.runRoot, path.join(controller.runsRoot, state.runId))

  const outShare = calls.find(args => args[0] === 'share' && args.includes(path.join(state.runRoot, 'out')))
  assert.ok(outShare, 'the out directory must be shared')
  assert.equal(outShare[outShare.indexOf('-s') + 1], 'C:\\cua-worker-out')
  assert.ok(outShare.includes('--allow-write'))

  const launch = calls.find(args => args[0] === 'exec' && args.includes('-c')
    && String(args[args.indexOf('-c') + 1]).includes('start-cua-worker.ps1'))
  assert.ok(launch, 'the worker launch command must be issued')
  const command = String(launch[launch.indexOf('-c') + 1])
  assert.ok(command.includes(` -Port ${controller.port} `))
  assert.ok(command.endsWith(' -OutDir C:\\cua-worker-out'))

  const first = await controller.inspect()
  assert.deepEqual(first.workspace, {
    hostPath: path.join(state.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  })

  const callCount = calls.length
  const reused = await controller.begin('start')
  assert.equal(reused.runId, state.runId)
  assert.equal(reused.runRoot, state.runRoot)
  assert.equal(calls.length, callCount)
  assert.deepEqual((await controller.inspect()).workspace, first.workspace)
})

test('stop and failed starts hide the previous workspace and the next start publishes a new run path', async (t) => {
  const { controller } = await fixture(t)
  const initial = await writeReadyState(controller, 'initial-run')
  const running = new Set([initial.sandboxId])
  await stubGuestStart(controller, running)

  const stopped = await controller.begin('stop')
  assert.equal(stopped.status, 'stopped')
  let snapshot = await controller.inspect()
  assert.equal(snapshot.workspace, null)
  assert.equal(snapshot.runId, initial.runId)

  const afterStop = await controller.begin('start')
  assert.notEqual(afterStop.runId, initial.runId)
  snapshot = await controller.inspect()
  assert.deepEqual(snapshot.workspace, {
    hostPath: path.join(afterStop.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  })
  const firstHostPath = snapshot.workspace.hostPath

  controller.healthy = async () => false
  controller.runtimeReady = () => false
  controller.prepareRuntime = async () => {
    throw new SandboxError('RUNTIME_PREPARE_FAILED', 'test preparation failure')
  }
  await assert.rejects(controller.begin('start'), error => error.code === 'RUNTIME_PREPARE_FAILED')
  const failed = await controller.readState()
  assert.equal(failed.status, 'failed')
  assert.notEqual(failed.runId, afterStop.runId)
  snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'failed')
  assert.equal(snapshot.workspace, null)
  assert.notEqual(firstHostPath, path.join(failed.runRoot, 'out', 'workspace'))

  controller.healthy = async () => true
  controller.runtimeReady = () => true
  const afterFailure = await controller.begin('start')
  assert.notEqual(afterFailure.runId, failed.runId)
  snapshot = await controller.inspect()
  assert.deepEqual(snapshot.workspace, {
    hostPath: path.join(afterFailure.runRoot, 'out', 'workspace'),
    guestPath: 'C:\\cua-worker-out\\workspace',
  })
  assert.notEqual(snapshot.workspace.hostPath, path.join(failed.runRoot, 'out', 'workspace'))
  assert.notEqual(snapshot.workspace.hostPath, firstHostPath)
})

test('G-01 safeErrorText redacts a bearer token, bounds long text, and keeps ordinary text', () => {
  const token = 'Q'.repeat(256)
  const redacted = safeErrorText(new Error(`request failed with Bearer ${token} and an ordinary detail`))
  assert.equal(redacted.includes(token), false)
  assert.match(redacted, /Bearer \[redacted\]/)
  assert.match(redacted, /ordinary detail/)

  const long = safeErrorText('x'.repeat(5000))
  assert.equal(long.length, 4001)
  assert.equal(long.slice(0, 4000), 'x'.repeat(4000))
  assert.equal(long.endsWith('…'), true)
  assert.equal(safeErrorText('plain failure text'), 'plain failure text')
})

test('G-02 first state-save failure returns START_FAILED and releases operation, lock, and clean', async (t) => {
  const { controller } = await fixture(t)
  const running = new Set()
  await stubGuestStart(controller, running)
  const realSaveState = controller.saveState.bind(controller)
  let saveCalls = 0
  controller.saveState = async (state) => {
    saveCalls += 1
    if (saveCalls === 1) throw new Error('synthetic state save failure')
    return realSaveState(state)
  }

  await assert.rejects(
    controller.begin('start'),
    error => error instanceof SandboxError
      && error.code === 'START_FAILED'
      && /Could not record the start attempt/.test(error.message)
      && /synthetic state save failure/.test(error.message),
  )
  assert.equal(saveCalls, 1)
  assert.equal(controller.operation, null)
  await assert.rejects(readFile(controller.stateFile, 'utf8'), { code: 'ENOENT' })

  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
  const cleaned = await controller.begin('clean')
  assert.equal(cleaned.status, 'stopped')
  assert.equal(controller.operation, null)
  await assert.rejects(readFile(controller.stateFile, 'utf8'), { code: 'ENOENT' })
  assert.equal(running.size, 0)
})

test('G-03 a failed failure-state save returns START_STATE_FAILED and leaves starting state persisted', async (t) => {
  const { controller } = await fixture(t)
  const running = new Set()
  await stubGuestStart(controller, running)
  controller.runtimeReady = () => false
  controller.prepareRuntime = async () => {
    throw new SandboxError('RUNTIME_PREPARE_FAILED', 'synthetic preparation failure')
  }
  const realSaveState = controller.saveState.bind(controller)
  let saveCalls = 0
  controller.saveState = async (state) => {
    saveCalls += 1
    if (saveCalls === 2) throw new Error('synthetic failure-state save failure')
    return realSaveState(state)
  }

  await assert.rejects(
    controller.begin('start'),
    error => error instanceof SandboxError
      && error.code === 'START_STATE_FAILED'
      && error.message.includes('synthetic preparation failure')
      && error.message.includes('synthetic failure-state save failure'),
  )
  assert.equal(saveCalls, 2)
  assert.equal(controller.operation, null)
  const persisted = await controller.readState()
  assert.equal(persisted.status, 'starting')
  assert.equal(persisted.ownerPid, process.pid)
  assert.equal(persisted.ownerInstanceId, controller.instanceId)
  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
})

test('G-04 cleanup and failure-state save both failing returns START_CLEANUP_FAILED and keeps starting state', async (t) => {
  const { controller } = await fixture(t)
  const old = await writeReadyState(controller, 'old-run')
  const running = new Set([old.sandboxId])
  controller.listRunning = async () => new Set(running)
  controller.stopNamedSandbox = async () => {
    throw new SandboxError('STOP_FAILED', 'synthetic cleanup failure')
  }
  controller.healthy = async () => false
  const realSaveState = controller.saveState.bind(controller)
  let saveCalls = 0
  controller.saveState = async (state) => {
    saveCalls += 1
    if (saveCalls === 2) throw new Error('synthetic failure-state save failure')
    return realSaveState(state)
  }

  await assert.rejects(
    controller.begin('start'),
    error => error instanceof SandboxError
      && error.code === 'START_CLEANUP_FAILED'
      && error.message.includes('Cleanup could not be confirmed')
      && error.message.includes('The failed state could not be saved')
      && error.message.includes('synthetic cleanup failure')
      && error.message.includes('synthetic failure-state save failure'),
  )
  assert.equal(saveCalls, 2)
  assert.equal(controller.operation, null)
  const persisted = await controller.readState()
  assert.equal(persisted.status, 'starting')
  assert.notEqual(persisted.status, 'ready')
  assert.equal(persisted.ownerPid, process.pid)
  assert.equal(persisted.ownerInstanceId, controller.instanceId)
  assert.equal(running.has(old.sandboxId), true)
  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
})

test('G-05 waitFor keeps the last predicate error on timeout and rejects a pre-aborted signal before waiting', async (t) => {
  const { controller } = await fixture(t)
  const predicateErrors = []
  let timeoutError
  try {
    await controller.waitFor(async () => {
      const error = new Error(`synthetic predicate failure [${predicateErrors.length + 1}]`)
      predicateErrors.push(error)
      throw error
    }, {
      timeoutMs: 100,
      intervalMs: 10,
      description: 'the synthetic condition',
    })
  } catch (error) {
    timeoutError = error
  }
  assert.ok(timeoutError instanceof SandboxError)
  assert.equal(timeoutError.code, 'TIMEOUT')
  assert.ok(predicateErrors.length >= 2)
  assert.equal(new Set(predicateErrors).size, predicateErrors.length)
  assert.equal(timeoutError.cause, predicateErrors.at(-1))
  assert.notEqual(timeoutError.cause, predicateErrors[0])
  assert.ok(timeoutError.message.includes(predicateErrors.at(-1).message))
  assert.equal(timeoutError.message.includes(predicateErrors[0].message), false)

  const abort = new AbortController()
  const reason = new Error('synthetic pre-aborted signal')
  abort.abort(reason)
  let calls = 0
  const startedAt = Date.now()
  await assert.rejects(
    controller.waitFor(async () => {
      calls += 1
      return true
    }, {
      timeoutMs: 60000,
      intervalMs: 10,
      description: 'the cancelled condition',
      signal: abort.signal,
    }),
    error => error === reason,
  )
  assert.equal(calls, 0)
  assert.ok(Date.now() - startedAt < 1000)
})

test('G-06 non-owner start, stop, and clean reject with BUSY_OTHER_HOST without changing state or stopping', async (t) => {
  const { controller } = await fixture(t)
  const state = await writeReadyState(controller, 'other-run', {
    ownerPid: process.ppid,
    ownerInstanceId: 'other-instance',
  })
  controller.listRunning = async () => new Set([state.sandboxId])
  const stopCalls = []
  controller.stopNamedSandbox = async (id) => { stopCalls.push(id) }
  const beforeText = await readFile(controller.stateFile, 'utf8')

  for (const action of ['start', 'stop', 'clean']) {
    await assert.rejects(
      controller.begin(action),
      error => error instanceof SandboxError && error.code === 'BUSY_OTHER_HOST',
    )
    assert.equal(controller.operation, null)
    assert.deepEqual(await controller.readState(), state)
    assert.equal(await readFile(controller.stateFile, 'utf8'), beforeText)
    assert.deepEqual(stopCalls, [])
  }
  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
})

test('G-07 start leaves an unrelated listed sandbox untouched', async (t) => {
  const { controller } = await fixture(t)
  const running = new Set(['other-sandbox'])
  const { calls, sandboxId } = await stubGuestStart(controller, running)
  const stubStop = controller.stopNamedSandbox
  const stopped = []
  controller.stopNamedSandbox = async (id) => {
    stopped.push(id)
    await stubStop(id)
  }

  const state = await controller.begin('start')
  assert.equal(state.status, 'ready')
  assert.equal(running.has('other-sandbox'), true)
  assert.equal(running.has(sandboxId), true)
  assert.equal(stopped.includes('other-sandbox'), false)
  assert.equal(calls.some(args => args[0] === 'stop' && args.includes('other-sandbox')), false)
  assert.deepEqual(stopped, [])
})

test('G-08 clean rejects while the owned sandbox is listed and keeps state and runs', async (t) => {
  const { controller } = await fixture(t)
  const state = await writeReadyState(controller, 'run-a')
  controller.listRunning = async () => new Set([state.sandboxId])
  const before = await controller.readState()
  const beforeText = await readFile(controller.stateFile, 'utf8')

  await assert.rejects(
    controller.begin('clean'),
    error => error instanceof SandboxError
      && error.code === 'SANDBOX_RUNNING'
      && /Stop the Windows Sandbox before cleaning/.test(error.message),
  )
  assert.equal(controller.operation, null)
  assert.deepEqual(await controller.readState(), before)
  assert.equal(await readFile(controller.stateFile, 'utf8'), beforeText)
  assert.equal(existsSync(state.runRoot), true)
  assert.equal(await readFile(path.join(state.runRoot, 'run', 'token.txt'), 'utf8'), 'test-token')
  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
})

test('G-09 an unhealthy listed ready run is replaced and the new run becomes ready', async (t) => {
  const { controller } = await fixture(t)
  const old = await writeReadyState(controller, 'old-run')
  const running = new Set([old.sandboxId])
  const { sandboxId } = await stubGuestStart(controller, running)
  const events = []
  const stubStop = controller.stopNamedSandbox
  const stubStart = controller.startNamedSandbox
  controller.stopNamedSandbox = async (id) => {
    events.push(`stop:${id}`)
    await stubStop(id)
  }
  controller.startNamedSandbox = async (id) => {
    events.push(`start:${id}`)
    return stubStart(id)
  }
  const healthyCalls = []
  controller.healthy = async () => {
    const healthy = healthyCalls.length > 0
    healthyCalls.push(healthy)
    return healthy
  }

  const next = await controller.begin('start')
  assert.equal(next.status, 'ready')
  assert.notEqual(next.runId, old.runId)
  assert.equal(next.runRoot, path.join(controller.runsRoot, next.runId))
  assert.equal(healthyCalls[0], false)
  assert.ok(healthyCalls.length >= 2)
  assert.deepEqual(events, [`stop:${sandboxId}`, `start:${sandboxId}`])
  assert.equal(running.has(sandboxId), true)
  const snapshot = await controller.inspect()
  assert.equal(snapshot.status, 'ready')
  assert.equal(snapshot.runId, next.runId)
  assert.equal(snapshot.workspace?.hostPath, path.join(next.runRoot, 'out', 'workspace'))
})

test('G-10 recover stops an unowned unhealthy listed run and skips a live foreign owner', async (t) => {
  const { controller } = await fixture(t)
  const leftover = await writeReadyState(controller, 'leftover', {
    ownerPid: null,
    ownerInstanceId: null,
  })
  const running = new Set([leftover.sandboxId])
  controller.listRunning = async () => new Set(running)
  controller.healthy = async () => false
  const stopped = []
  controller.stopNamedSandbox = async (id) => {
    stopped.push(id)
    running.delete(id)
  }

  const outcome = await controller.recover()
  assert.deepEqual(outcome, { adopted: false, stopped: true })
  assert.deepEqual(stopped, [leftover.sandboxId])
  const after = await controller.readState()
  assert.equal(after.status, 'stopped')
  assert.equal(after.ownerPid, null)
  assert.equal(after.ownerInstanceId, null)
  assert.equal(after.lastRunId, 'leftover')
  assert.equal(running.has(leftover.sandboxId), false)

  const { controller: foreignController } = await fixture(t)
  const foreign = await writeReadyState(foreignController, 'foreign-run', {
    ownerPid: process.ppid,
    ownerInstanceId: 'other-instance',
  })
  foreignController.listRunning = async () => new Set([foreign.sandboxId])
  let foreignStopCalls = 0
  let foreignHealthyCalls = 0
  foreignController.stopNamedSandbox = async () => { foreignStopCalls += 1 }
  foreignController.healthy = async () => {
    foreignHealthyCalls += 1
    return true
  }
  const beforeText = await readFile(foreignController.stateFile, 'utf8')
  const skipped = await foreignController.recover()
  assert.deepEqual(skipped, { adopted: false, stopped: false })
  assert.equal(foreignStopCalls, 0)
  assert.equal(foreignHealthyCalls, 0)
  assert.equal(await readFile(foreignController.stateFile, 'utf8'), beforeText)
})

test('G-11 shutdown cancels an in-flight start and finishes with stopped state, no operation, and no lock', async (t) => {
  const { controller } = await fixture(t)
  const running = new Set()
  await stubGuestStart(controller, running)
  controller.runtimeReady = () => false
  let prepareCalls = 0
  let entered
  const prepareEntered = new Promise((resolve) => { entered = resolve })
  controller.prepareRuntime = (signal) => {
    prepareCalls += 1
    entered()
    return new Promise((resolve, reject) => {
      void resolve
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  }

  const starting = controller.begin('start')
  await prepareEntered
  const shuttingDown = controller.shutdown()
  await assert.rejects(
    starting,
    error => error instanceof SandboxError
      && error.code === 'START_FAILED'
      && error.cause?.name === 'AbortError',
  )
  await shuttingDown
  assert.equal(prepareCalls, 1)
  assert.equal(controller.operation, null)
  assert.equal(controller.currentAbort, undefined)
  assert.equal(controller.lockToken, undefined)
  assert.equal(controller.connectProcess, undefined)
  assert.equal(controller.closed, true)
  assert.equal((await controller.readState()).status, 'stopped')
  await controller.tail
  const probe = await controller.acquireLock('probe')
  await controller.releaseLock(probe)
})
