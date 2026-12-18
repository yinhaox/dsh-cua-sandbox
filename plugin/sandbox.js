/**
 * Host-side Windows Sandbox lifecycle for the DSH CUA plugin.
 *
 * One installation owns one UUID-named sandbox. `wsb start --id <uuid>` makes
 * that identity the Windows Sandbox environment ID, so the operating system
 * rejects a second concurrent launch of the same sandbox. A cross-process lock
 * serializes this plugin's start, stop, restart, and clean operations when more
 * than one DSH Host uses the same state directory.
 */

import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const VERSION = 2
const RUNTIME_VERSION = 1
const RUNTIME_PACKAGES = Object.freeze({
  dsh: '0.3.0-rc.3',
  supergateway: '4.5.0',
})
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const REQUIRED_RUNTIME = [
  ['node.exe'],
  ['node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'],
  ['node_modules', '@deepseek-ai', 'dsh-cua-windows', 'native', 'bin', 'win-x64', 'dsh-cua-windows.exe'],
  ['node_modules', 'supergateway', 'dist', 'index.js'],
]
const MAX_ERROR_LENGTH = 4000
const MAX_CAPTURE_LENGTH = 64 * 1024
const DEFAULT_STATE_DIR = path.join(process.env.DSH_HOME || path.join(homedir(), '.dsh'), 'cua-sandbox')
const GUEST_OUT_DIR = 'C:\\cua-worker-out'
const GUEST_WORKSPACE_DIR = path.win32.join(GUEST_OUT_DIR, 'workspace')
const WINDOWS_RESERVED_NAME = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3])$/
const INSPECT_OBSERVATION_ATTEMPTS = 3

/** Stable failure codes surfaced by the plugin routes and tool. */
export class SandboxError extends Error {
  /**
   * @param {string} code stable machine-readable code.
   * @param {string} message human-readable, token-free explanation.
   * @param {unknown} [cause] original failure.
   */
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'SandboxError'
    this.code = code
  }
}

/**
 * Assert a positive integer within an inclusive range.
 * @param {unknown} value candidate value.
 * @param {string} field config field name.
 * @param {number} min smallest accepted value.
 * @param {number} max largest accepted value.
 * @returns {number} the validated integer.
 */
export function integerField(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`cua-sandbox: ${field} must be an integer from ${min} to ${max}`)
  }
  return value
}

/**
 * Resolve the Windows Sandbox CLI, preferring an explicit path. The App
 * Execution Alias under WindowsApps cannot be stat'ed reliably from Node, so
 * the default uses the PATH name and lets the process launch report absence.
 * @param {string | undefined} configured path from plugin config.
 * @returns {string} executable path or command name.
 */
export function resolveWsb(configured) {
  return configured || 'wsb.exe'
}

/**
 * Truncate an error message and remove bearer tokens from it.
 * @param {unknown} error thrown value.
 * @returns {string} safe, bounded message.
 */
export function safeErrorText(error) {
  const raw = error instanceof Error ? error.message : String(error)
  const redacted = raw.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
  return redacted.length > MAX_ERROR_LENGTH ? `${redacted.slice(0, MAX_ERROR_LENGTH)}…` : redacted
}

/**
 * Check whether a process ID belongs to a live process.
 * @param {number | null | undefined} pid process ID.
 * @returns {boolean} true when the process is believed to exist.
 */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error && typeof error === 'object' && error.code === 'EPERM'
  }
}

/**
 * Append output to a bounded in-memory capture.
 * @param {string} current current capture.
 * @param {Buffer | string} chunk new output.
 * @returns {string} latest tail.
 */
function capture(current, chunk) {
  const addition = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
  const next = current + addition
  return next.length > MAX_CAPTURE_LENGTH ? next.slice(next.length - MAX_CAPTURE_LENGTH) : next
}

/**
 * Check that a persisted run identifier is exactly one Windows path segment.
 * @param {unknown} value candidate run identifier.
 * @returns {boolean} whether the value names a direct child of runsRoot.
 */
function isRunIdSegment(value) {
  if (typeof value !== 'string' || value === '' || value === '.' || value === '..') return false
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(value)) return false
  if (/[. ]$/.test(value) || /^[. ]+$/.test(value)) return false
  return !WINDOWS_RESERVED_NAME.test(value.split('.')[0].trim().toUpperCase())
}

/**
 * Compare two normalized absolute paths using the host filesystem's rules.
 * @param {string} left first normalized path.
 * @param {string} right second normalized path.
 * @returns {boolean} whether the paths name the same location.
 */
function samePath(left, right) {
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right
}

/**
 * Derive the run workspace paths without accessing the filesystem.
 * @param {Record<string, any> | null} state persisted state for this run.
 * @param {string} runsRoot absolute root containing per-run directories.
 * @param {string} instanceId controller instance that must own the state.
 * @returns {{ hostPath: string, guestPath: string } | null} workspace paths when the run identity is valid.
 */
function workspacePathsFor(state, runsRoot, instanceId) {
  if (state?.ownerInstanceId !== instanceId) return null
  const { runId, runRoot } = state
  if (!isRunIdSegment(runId) || typeof runRoot !== 'string' || !path.isAbsolute(runRoot)) return null
  const normalized = path.resolve(runRoot)
  if (!samePath(normalized, path.resolve(runsRoot, runId))) return null
  return {
    hostPath: path.join(normalized, 'out', 'workspace'),
    guestPath: GUEST_WORKSPACE_DIR,
  }
}

/**
 * Run one host executable without a shell and collect bounded output.
 * @param {string} file executable path.
 * @param {string[]} args argument list.
 * @param {{ signal?: AbortSignal, timeoutMs?: number, cwd?: string, env?: NodeJS.ProcessEnv }} [options]
 * @returns {Promise<{ code: number | null, signal: string | null, stdout: string, stderr: string }>}
 */
export function runProcess(file, args, options = {}) {
  const { signal, timeoutMs, cwd, env } = options
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('Aborted'))
  return new Promise((resolve, reject) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let timer
    let terminatingError
    let graceTimer
    let terminateFallback
    let exitState
    /** @param {() => void} value */
    const done = value => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (graceTimer !== undefined) clearTimeout(graceTimer)
      if (terminateFallback !== undefined) clearTimeout(terminateFallback)
      signal?.removeEventListener('abort', onAbort)
      value()
    }
    const destroyPipes = () => {
      child.stdout?.destroy()
      child.stderr?.destroy()
    }
    /**
     * Stop the whole process tree. If the original process already exited but
     * one of its descendants still holds stdout open, do not keep the lock for
     * that descendant; destroy the pipes and settle with the termination error.
     * @param {Error} error reason the command is being stopped.
     */
    const terminate = (error) => {
      if (settled || terminatingError !== undefined) return
      terminatingError = error
      if (exitState !== undefined) {
        destroyPipes()
        done(() => reject(error))
        return
      }
      terminateProcessTree(child)
      terminateFallback = setTimeout(() => {
        destroyPipes()
        done(() => reject(error))
      }, 5000)
    }
    const onAbort = () => {
      terminate(signal?.reason instanceof Error
        ? signal.reason
        : new SandboxError('ABORTED', `${path.basename(file)} was cancelled.`))
    }
    const child = spawn(file, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', chunk => { stdout = capture(stdout, chunk) })
    child.stderr.on('data', chunk => { stderr = capture(stderr, chunk) })
    child.on('error', error => done(() => reject(error)))
    child.on('exit', (code, exitSignal) => {
      exitState = { code, signal: exitSignal }
      if (terminatingError !== undefined) {
        destroyPipes()
        done(() => reject(terminatingError))
        return
      }
      // An orphaned grandchild can hold the inherited pipes open after the
      // command itself has exited. Wait briefly for output to drain, then settle
      // from the exit result instead of waiting indefinitely for 'close'.
      graceTimer = setTimeout(() => {
        destroyPipes()
        done(() => resolve({ code, signal: exitSignal, stdout, stderr }))
      }, 1000)
    })
    child.on('close', (code, exitSignal) => {
      if (terminatingError !== undefined) {
        done(() => reject(terminatingError))
        return
      }
      done(() => resolve({ code, signal: exitSignal, stdout, stderr }))
    })
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        terminate(new SandboxError('TIMEOUT', `Command timed out after ${Math.round(timeoutMs / 1000)} s: ${path.basename(file)}`))
      }, timeoutMs)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Stop a command and its descendants. Windows needs taskkill for the tree;
 * `child.kill()` only terminates the immediate process.
 * @param {import('node:child_process').ChildProcess} child process to stop.
 */
function terminateProcessTree(child) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform !== 'win32') {
    try { child.kill('SIGKILL') } catch (error) { void error }
    return
  }
  let killer
  try {
    killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  } catch (error) {
    try { child.kill() } catch (killError) { void killError }
    return
  }
  killer.once('error', () => {
    try { child.kill() } catch (error) { void error }
  })
  killer.once('exit', (code) => {
    if (code !== 0 && child.exitCode === null) {
      try { child.kill() } catch (error) { void error }
    }
  })
}

/**
 * Controller for the one named Windows Sandbox managed by this plugin.
 */
export class SandboxController {
  /**
   * @param {{
   *   projectRoot: string,
   *   stateDir?: string,
   *   runtimeDir?: string,
   *   port?: number,
   *   memoryMB?: number,
   *   network?: 'on' | 'firewall',
   *   sandboxTimeoutSec?: number,
   *   workerTimeoutSec?: number,
   *   prepareTimeoutSec?: number,
   *   wsbPath?: string,
   *   powershellPath?: string,
   *   log?: (level: 'info' | 'warn' | 'error', message: string) => void,
   * }} options
   */
  constructor(options) {
    this.projectRoot = path.resolve(options.projectRoot)
    this.stateRoot = path.resolve(options.stateDir ?? DEFAULT_STATE_DIR)
    this.runtimeDir = path.resolve(options.runtimeDir ?? path.join(this.projectRoot, 'runtime'))
    this.workerDir = path.join(this.projectRoot, 'worker')
    this.prepareScript = path.join(this.projectRoot, 'host', 'prepare-worker.ps1')
    this.port = integerField(options.port ?? 8123, 'port', 1, 65535)
    this.memoryMB = integerField(options.memoryMB ?? 8192, 'memoryMB', 1024, 65536)
    this.network = options.network ?? 'on'
    if (this.network !== 'on' && this.network !== 'firewall') {
      throw new Error('cua-sandbox: network must be "on" or "firewall"')
    }
    this.sandboxTimeoutMs = integerField(options.sandboxTimeoutSec ?? 180, 'sandboxTimeoutSec', 10, 1800) * 1000
    this.workerTimeoutMs = integerField(options.workerTimeoutSec ?? 180, 'workerTimeoutSec', 10, 1800) * 1000
    this.prepareTimeoutMs = integerField(options.prepareTimeoutSec ?? 1200, 'prepareTimeoutSec', 60, 7200) * 1000
    this.wsbPath = resolveWsb(options.wsbPath)
    const systemRoot = process.env.SystemRoot || 'C:\\Windows'
    this.powershellPath = options.powershellPath ?? path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    this.log = options.log ?? (() => {})
    this.instanceId = randomUUID()
    this.stateFile = path.join(this.stateRoot, 'current.json')
    this.identityFile = path.join(this.stateRoot, 'identity.json')
    this.lockFile = path.join(this.stateRoot, 'operation.lock')
    this.lockName = `\\\\.\\pipe\\dsh-cua-sandbox-${createHash('sha256')
      .update(this.stateRoot.toLowerCase()).digest('hex').slice(0, 32)}`
    this.runsRoot = path.join(this.stateRoot, 'runs')
    this.operation = null
    // Advances when persisted state or the active operation changes.
    this.stateRevision = 0
    this.currentAbort = undefined
    this.tail = Promise.resolve()
    this.closed = false
    this.shutdownPromise = undefined
    this.listCache = undefined
    this.lastPreparation = undefined
    this.cleaned = false
    this.lockServer = undefined
    this.lockToken = undefined
    this.connectProcess = undefined
  }

  /** @returns {boolean} whether all worker runtime files are present. */
  runtimeReady() {
    if (!REQUIRED_RUNTIME.every(parts => existsSync(path.join(this.runtimeDir, ...parts)))
      || !existsSync(this.prepareScript)
      || !existsSync(path.join(this.workerDir, 'start-cua-worker.ps1'))
      || !existsSync(path.join(this.workerDir, 'cua-mcp.patch.yml'))) return false
    try {
      const text = readFileSync(path.join(this.runtimeDir, 'worker-runtime.json'), 'utf8').replace(/^\uFEFF/, '')
      const marker = JSON.parse(text)
      return marker?.schemaVersion === RUNTIME_VERSION
        && marker.dsh === RUNTIME_PACKAGES.dsh
        && marker.supergateway === RUNTIME_PACKAGES.supergateway
        && marker.node === process.version
    } catch {
      return false
    }
  }

  /**
   * Read the persisted current state.
   * @returns {Promise<Record<string, any> | null>} state or null when absent.
   */
  async readState() {
    let text
    try {
      text = await readFile(this.stateFile, 'utf8')
    } catch (error) {
      if (error && typeof error === 'object' && error.code === 'ENOENT') return null
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      throw new SandboxError('STATE_CORRUPT', 'The CUA sandbox state file is not valid JSON. Clean the state directory and retry.', error)
    }
    if (parsed === null || typeof parsed !== 'object' || parsed.version !== VERSION) {
      throw new SandboxError('STATE_INVALID', 'The CUA sandbox state file has an unsupported format. Clean the state directory and retry.')
    }
    return parsed
  }

  /**
   * Persist the current state atomically.
   * @param {Record<string, any>} state complete state object.
   */
  async saveState(state) {
    await mkdir(this.stateRoot, { recursive: true })
    this.cleaned = false
    const temp = `${this.stateFile}.${process.pid}.${randomUUID()}.tmp`
    await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    try {
      await rename(temp, this.stateFile)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
    this.stateRevision += 1
  }

  /**
   * Read the installation's stable sandbox UUID, creating it on first use.
   * @returns {Promise<string>} UUID used as the Windows Sandbox environment ID.
   */
  async getSandboxId() {
    await mkdir(this.stateRoot, { recursive: true })
    const readIdentity = async () => {
      let text
      try {
        text = await readFile(this.identityFile, 'utf8')
      } catch (error) {
        if (error && typeof error === 'object' && error.code === 'ENOENT') return undefined
        throw error
      }
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch (error) {
        throw new SandboxError('IDENTITY_CORRUPT', 'The CUA sandbox identity file is invalid.', error)
      }
      if (typeof parsed?.sandboxId !== 'string' || !GUID_PATTERN.test(parsed.sandboxId)) {
        throw new SandboxError('IDENTITY_INVALID', 'The CUA sandbox identity file does not contain a valid UUID.')
      }
      return parsed.sandboxId
    }
    const existing = await readIdentity()
    if (existing !== undefined) return existing
    const id = randomUUID()
    try {
      await writeFile(this.identityFile, `${JSON.stringify({ version: 1, sandboxId: id }, null, 2)}\n`, { flag: 'wx' })
      return id
    } catch (error) {
      if (error && typeof error === 'object' && error.code === 'EEXIST') {
        const raced = await readIdentity()
        if (raced !== undefined) return raced
      }
      throw error
    }
  }

  /**
   * Read the bearer token of a run without persisting the value in state.
   * @param {Record<string, any> | null | undefined} state current state.
   * @returns {Promise<string | undefined>} token when the run has one.
   */
  async readToken(state) {
    if (typeof state?.runRoot !== 'string') return undefined
    try {
      const token = (await readFile(path.join(state.runRoot, 'run', 'token.txt'), 'utf8')).trim()
      return token || undefined
    } catch (error) {
      if (error && typeof error === 'object' && error.code === 'ENOENT') return undefined
      throw error
    }
  }

  /**
   * Query `wsb list` with a short cache so frequent UI polling is inexpensive.
   * @param {AbortSignal} [signal] cancellation for the CLI process.
   * @returns {Promise<Set<string>>} running sandbox IDs.
   */
  async listRunning(signal) {
    const now = Date.now()
    if (this.listCache !== undefined && now - this.listCache.at < 900) {
      signal?.throwIfAborted()
      return new Set(this.listCache.ids)
    }
    const result = await this.wsb(['list'], { timeoutMs: 30000, signal })
    const environments = Array.isArray(result?.WindowsSandboxEnvironments) ? result.WindowsSandboxEnvironments : []
    const ids = environments.map(item => item?.Id).filter(id => typeof id === 'string')
    this.listCache = { at: now, ids }
    return new Set(ids)
  }

  /**
   * Run one `wsb` command with `--raw` and parse its JSON answer.
   * @param {string[]} args command arguments before `--raw`.
   * @param {{ timeoutMs?: number, allowNonZero?: boolean, signal?: AbortSignal }} [options]
   * @returns {Promise<any>} parsed reply or the raw text.
   */
  async wsb(args, options = {}) {
    let result
    try {
      result = await runProcess(this.wsbPath, [...args, '--raw'], {
        timeoutMs: options.timeoutMs ?? 60000,
        signal: options.signal,
      })
    } catch (error) {
      if (error && typeof error === 'object' && (error.code === 'ENOENT' || error.code === 'EACCES')) {
        throw new SandboxError(
          'WSB_UNAVAILABLE',
          'Windows Sandbox CLI not found. Enable Windows Sandbox and the Windows Sandbox CLI package, then reopen DSH. If DSH runs without the WindowsApps directory on PATH, set config.wsbPath to the wsb.exe path.',
          error,
        )
      }
      throw error
    }
    if (result.code !== 0 && options.allowNonZero !== true) {
      const detail = (result.stderr || result.stdout || '').trim()
      throw new SandboxError('WSB_FAILED', `wsb ${args[0]} failed (exit ${String(result.code)}): ${detail}`)
    }
    const text = result.stdout.trim()
    if (text === '') return undefined
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  /**
   * Update the visible phase of the running operation.
   * @param {string} phase phase key.
   */
  setPhase(phase) {
    if (this.operation !== null) this.operation.phase = phase
  }

  /**
   * Test the worker's health endpoint.
   * @param {Record<string, any>} state state carrying ip and port.
   * @param {AbortSignal} [signal] cancellation.
   * @returns {Promise<boolean>} whether health returned HTTP 200.
   */
  async healthy(state, signal) {
    if (typeof state?.ip !== 'string' || state.ip === '' || !Number.isInteger(state?.port)) return false
    const timeout = AbortSignal.timeout(3500)
    const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    try {
      const response = await fetch(`http://${state.ip}:${state.port}/healthz`, { signal: combined })
      await response.body?.cancel()
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Compute a client-facing snapshot without starting or stopping anything.
   * Re-reads state and the running list when either changes during observation.
   * @returns {Promise<Record<string, any>>} serializable snapshot.
   */
  async inspect() {
    const sandboxId = await this.getSandboxId()
    let state
    let stateError
    let wsbAvailable = true
    let running = new Set()
    let listError
    let observedRevision = this.stateRevision
    let observationConsistent = false
    for (let attempt = 0; attempt < INSPECT_OBSERVATION_ATTEMPTS; attempt += 1) {
      observedRevision = this.stateRevision
      state = undefined
      stateError = undefined
      wsbAvailable = true
      running = new Set()
      listError = undefined
      try {
        state = await this.readState()
      } catch (error) {
        state = null
        stateError = safeErrorText(error)
      }
      try {
        running = await this.listRunning()
      } catch (error) {
        wsbAvailable = false
        listError = safeErrorText(error)
      }
      if (this.operation !== null) break
      if (this.stateRevision === observedRevision) {
        observationConsistent = true
        break
      }
    }
    const currentObservation = observationConsistent
      && this.operation === null
      && this.stateRevision === observedRevision
    let status = state?.status ?? (stateError === undefined ? 'stopped' : 'failed')
    let lastError = stateError ?? (typeof state?.error === 'string' && state.error !== '' ? state.error : null)
    const listed = running.has(sandboxId)
    if (this.operation === null && wsbAvailable) {
      if (status === 'ready' && !listed) {
        status = 'stopped'
        lastError = lastError ?? 'The managed sandbox is no longer running.'
      } else if (status === 'starting' && !listed) {
        status = 'failed'
        lastError = lastError ?? 'The previous start was interrupted before the sandbox became ready.'
      } else if (status === 'starting' && listed) {
        status = 'failed'
        lastError = lastError ?? 'The previous start was interrupted. Restart the sandbox to continue.'
      }
    }
    const ownerActive = state?.ownerPid !== null && state?.ownerPid !== undefined
      && state.ownerPid !== process.pid && pidAlive(state.ownerPid) && state.ownerInstanceId !== this.instanceId
    const runtimeReady = this.runtimeReady()
    const ownedByThisProcess = state?.ownerInstanceId === this.instanceId
    const workspace = currentObservation && status === 'ready' && listed && wsbAvailable && ownedByThisProcess
      ? workspacePathsFor(state, this.runsRoot, this.instanceId)
      : null
    return {
      version: VERSION,
      sandboxId,
      status,
      stateStatus: state?.status ?? 'stopped',
      listed,
      wsbAvailable,
      lastError,
      stateError: stateError ?? null,
      operation: this.operation === null ? null : {
        action: this.operation.action,
        phase: this.operation.phase,
        startedAt: this.operation.startedAt,
      },
      owner: {
        pid: state?.ownerPid ?? null,
        ownedByThisProcess,
        foreign: ownerActive,
      },
      otherSandboxes: [...running].filter(id => id !== sandboxId),
      runtime: {
        ready: runtimeReady,
        lastPreparation: this.lastPreparation ?? null,
      },
      runId: state?.runId ?? null,
      startedAt: state?.startedAt ?? null,
      readyAt: state?.readyAt ?? null,
      stoppedAt: state?.stoppedAt ?? null,
      updatedAt: state?.updatedAt ?? null,
      port: this.port,
      memoryMB: this.memoryMB,
      network: this.network,
      paths: {
        stateRoot: this.stateRoot,
        runsRoot: this.runsRoot,
        runtimeDir: this.runtimeDir,
      },
      workspace,
      wsbError: listError ?? null,
    }
  }

  /**
   * Wait for a predicate, updating the operation phase while it waits.
   * @template T
   * @param {() => Promise<T | undefined> | T | undefined} predicate tested condition.
   * @param {{ timeoutMs: number, intervalMs?: number, description: string, phase?: string, signal?: AbortSignal }} options
   * @returns {Promise<T>} predicate result.
   */
  async waitFor(predicate, options) {
    if (options.phase !== undefined) this.setPhase(options.phase)
    const deadline = Date.now() + options.timeoutMs
    let lastError
    while (true) {
      options.signal?.throwIfAborted()
      try {
        const value = await predicate()
        if (value !== undefined && value !== false && value !== null) return value
      } catch (error) {
        lastError = error
      }
      if (Date.now() >= deadline) {
        throw new SandboxError(
          'TIMEOUT',
          `Timed out after ${Math.round(options.timeoutMs / 1000)} s while waiting for ${options.description}.${lastError ? ` ${safeErrorText(lastError)}` : ''}`,
          lastError,
        )
      }
      await delay(options.intervalMs ?? 1000, undefined, { signal: options.signal })
    }
  }

  /**
   * Read the diagnostic holder record left beside the named-pipe lock. The
   * record is informational; ownership comes from the operating-system pipe.
   * @returns {Promise<Record<string, any> | undefined>} last recorded holder.
   */
  async readLockHolder() {
    try {
      return JSON.parse(await readFile(this.lockFile, 'utf8'))
    } catch {
      return undefined
    }
  }

  /**
   * Release the named-pipe listener that provides cross-process exclusion.
   * Windows closes the pipe automatically if this process exits abnormally.
   * @param {import('node:net').Server} server listening server.
   */
  async closeLockServer(server) {
    await new Promise((resolve) => {
      server.close(() => resolve())
    })
  }

  /**
   * Acquire the cross-process operation lock. A Windows named pipe is held
   * open for the operation: exactly one Host can create it, and the OS closes
   * it when that Host dies, so a stale JSON file can never become the lock.
   * @param {string} action operation name for diagnostics.
   * @returns {Promise<string>} unique lock token for release.
   */
  async acquireLock(action) {
    await mkdir(this.stateRoot, { recursive: true })
    const token = randomUUID()
    const server = createServer(socket => socket.destroy())
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.removeListener('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.removeListener('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(this.lockName)
      })
    } catch (error) {
      if (error?.code === 'EADDRINUSE') {
        const holder = await this.readLockHolder()
        if (holder?.pid === process.pid && holder?.instanceId === this.instanceId) {
          throw new SandboxError('BUSY', 'The Windows Sandbox is already processing an operation.', error)
        }
        const owner = Number.isInteger(holder?.pid) ? ` (PID ${holder.pid})` : ''
        throw new SandboxError(
          'BUSY_OTHER_HOST',
          `Another DSH process${owner} is managing the Windows Sandbox. Close it or try again after it finishes.`,
          error,
        )
      }
      throw error
    }
    this.lockServer = server
    this.lockToken = token
    const holder = {
      pid: process.pid,
      instanceId: this.instanceId,
      token,
      action,
      acquiredAt: new Date().toISOString(),
    }
    try {
      await writeFile(this.lockFile, `${JSON.stringify(holder)}\n`, 'utf8')
    } catch (error) {
      this.lockServer = undefined
      this.lockToken = undefined
      await this.closeLockServer(server).catch(() => {})
      throw error
    }
    return token
  }

  /**
   * Release the pipe and diagnostic record owned by this operation.
   * @param {string} token token returned by acquireLock.
   */
  async releaseLock(token) {
    if (this.lockToken !== token) {
      this.log('warn', 'Ignoring an attempt to release a sandbox lock owned by another operation.')
      return
    }
    const server = this.lockServer
    this.lockServer = undefined
    this.lockToken = undefined
    try {
      const holder = JSON.parse(await readFile(this.lockFile, 'utf8'))
      if (holder?.token === token) await rm(this.lockFile, { force: true })
    } catch (error) {
      if (!(error && typeof error === 'object' && error.code === 'ENOENT')) {
        this.log('warn', `Could not release the sandbox lock: ${safeErrorText(error)}`)
      }
    } finally {
      if (server !== undefined) await this.closeLockServer(server).catch((error) => {
        this.log('warn', `Could not close the sandbox lock pipe: ${safeErrorText(error)}`)
      })
    }
  }

  /**
   * Serialize one state-mutating action across Host processes.
   * @template T
   * @param {string} action operation name.
   * @param {() => Promise<T>} operation body.
   * @returns {Promise<T>} operation result.
   */
  async withLock(action, operation) {
    const token = await this.acquireLock(action)
    try {
      return await operation()
    } finally {
      await this.releaseLock(token)
    }
  }

  /**
   * Install the pinned worker runtime through the existing preparation script.
   * @param {AbortSignal | undefined} signal cancellation.
   */
  async prepareRuntime(signal) {
    this.setPhase('preparing-runtime')
    this.log('info', 'Preparing the Windows Sandbox worker runtime.')
    const result = await runProcess(
      this.powershellPath,
      [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-File', this.prepareScript,
        '-RuntimeDir', this.runtimeDir,
        '-NodeExe', process.execPath,
        '-DshVersion', RUNTIME_PACKAGES.dsh,
        '-SupergatewayVersion', RUNTIME_PACKAGES.supergateway,
        '-Force',
      ],
      { timeoutMs: this.prepareTimeoutMs, signal, cwd: this.projectRoot },
    )
    await mkdir(this.stateRoot, { recursive: true })
    await writeFile(
      path.join(this.stateRoot, 'prepare-runtime.log'),
      `${result.stdout}\n${result.stderr}\n`,
      'utf8',
    ).catch(() => {})
    if (result.code !== 0 || !this.runtimeReady()) {
      throw new SandboxError(
        'RUNTIME_PREPARE_FAILED',
        `Could not prepare the Windows worker runtime. ${(result.stderr || result.stdout || '').trim().slice(-1200)}`,
      )
    }
    this.lastPreparation = new Date().toISOString()
  }

  /**
   * Build the single-line Windows Sandbox configuration.
   * @returns {string} configuration XML.
   */
  sandboxConfig() {
    return '<Configuration>'
      + '<vGPU>Disable</vGPU>'
      + '<Networking>Enable</Networking>'
      + '<ClipboardRedirection>Disable</ClipboardRedirection>'
      + '<PrinterRedirection>Disable</PrinterRedirection>'
      + '<AudioInput>Disable</AudioInput>'
      + '<VideoInput>Disable</VideoInput>'
      + '<ProtectedClient>Enable</ProtectedClient>'
      + `<MemoryInMB>${this.memoryMB}</MemoryInMB>`
      + '</Configuration>'
  }

  /**
   * Write the worker inputs for one run. The trailing newline matters to older
   * Windows scripting hosts that read the generated command file.
   * @param {string} runRoot run directory root.
   * @returns {Promise<string>} generated bearer token.
   */
  async prepareRunFiles(runRoot) {
    const runDir = path.join(runRoot, 'run')
    const outDir = path.join(runRoot, 'out')
    await mkdir(runDir, { recursive: true })
    await mkdir(outDir, { recursive: true })
    const token = randomBytes(32).toString('hex')
    await writeFile(path.join(runDir, 'token.txt'), token, 'ascii')
    await copyFile(path.join(this.workerDir, 'cua-mcp.patch.yml'), path.join(runDir, 'cua-mcp.patch.yml'))
    const launchCmd = [
      '@echo off',
      '"C:\\cua-worker\\runtime\\node.exe" "C:\\cua-worker\\runtime\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js" --profile cua-mcp --patch "C:\\cua-worker\\run\\cua-mcp.patch.yml"',
      'exit /b %ERRORLEVEL%',
    ].join('\r\n')
    await writeFile(path.join(runDir, 'launch-cua-mcp.cmd'), `${launchCmd}\r\n`, 'ascii')
    return token
  }

  /**
   * Wait for the guest's interactive user session to accept commands.
   * @param {string} sandboxId named sandbox UUID.
   * @param {AbortSignal | undefined} signal cancellation.
   */
  async waitForExistingLogin(sandboxId, signal) {
    await this.waitFor(async () => {
      const result = await this.wsb(
        ['exec', '--id', sandboxId, '-r', 'ExistingLogin', '-c', 'cmd /c exit 0'],
        { timeoutMs: 45000, allowNonZero: true, signal },
      )
      return result?.ExitCode === 0 ? true : undefined
    }, {
      timeoutMs: this.sandboxTimeoutMs,
      description: 'the interactive sandbox user session',
      phase: 'opening-session',
      signal,
    })
  }

  /**
   * Run one command in the guest and require exit code zero.
   * @param {string} sandboxId named sandbox UUID.
   * @param {'ExistingLogin' | 'System'} runAs guest context.
   * @param {string} command command string.
   * @param {string} description phase label.
   */
  async guestCommand(sandboxId, runAs, command, description, signal) {
    const result = await this.wsb(
      ['exec', '--id', sandboxId, '-r', runAs, '-c', command],
      { timeoutMs: 120000, signal },
    )
    if (!result || typeof result.ExitCode !== 'number' || result.ExitCode !== 0) {
      throw new SandboxError('GUEST_COMMAND_FAILED', `Guest command failed while ${description} (exit ${String(result?.ExitCode ?? 'unknown')}).`)
    }
  }

  /**
   * Start the named sandbox. Hyper-V may still hold the previous environment
   * briefly after `wsb stop` and after the ID leaves `wsb list`; an immediate
   * reuse of the stable ID then fails with 0x8037010F (already exists). Wait
   * for that specific transient condition instead of changing identity.
   * @param {string} sandboxId stable named sandbox UUID.
   * @param {AbortSignal | undefined} signal cancellation.
   * @returns {Promise<any>} parsed `wsb start` result.
   */
  async startNamedSandbox(sandboxId, signal) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.wsb(
          ['start', '--id', sandboxId, '--config', this.sandboxConfig()],
          { timeoutMs: 120000, signal },
        )
      } catch (error) {
        const releasesSlowly = error instanceof SandboxError && error.code === 'WSB_FAILED'
          && /0x8037010f/i.test(error.message)
        if (!releasesSlowly || attempt >= 40) throw error
        this.log('info', `Waiting for Windows Sandbox to release ${sandboxId} before reusing its identity.`)
        this.setPhase('waiting-for-release')
        await delay(1500, undefined, { signal })
        this.setPhase('creating-sandbox')
      }
    }
  }

  /**
   * Stop the named sandbox and wait until `wsb list` no longer reports it.
   * @param {string} sandboxId sandbox UUID.
   */
  async stopNamedSandbox(sandboxId, signal) {
    await this.wsb(['stop', '--id', sandboxId], { timeoutMs: 60000, allowNonZero: true, signal })
    this.listCache = undefined
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      if (!(await this.listRunning(signal)).has(sandboxId)) {
        await this.closeConnectProcess()
        return
      }
      await delay(700, undefined, { signal })
    }
    throw new SandboxError('STOP_FAILED', 'Windows Sandbox is still listed after the stop request.')
  }

  /**
   * Start the interactive sandbox window connection and keep track of its
   * process so a spawn failure is routed through the normal start failure path.
   * @param {string} sandboxId stable sandbox UUID.
   */
  async openConnectProcess(sandboxId) {
    const connect = spawn(this.wsbPath, ['connect', '--id', sandboxId], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    this.connectProcess = connect
    await new Promise((resolve, reject) => {
      const onSpawn = () => {
        connect.removeListener('error', onError)
        resolve()
      }
      const onError = (error) => {
        connect.removeListener('spawn', onSpawn)
        if (this.connectProcess === connect) this.connectProcess = undefined
        reject(new SandboxError('CONNECT_FAILED', `Could not open the Windows Sandbox window: ${safeErrorText(error)}`, error))
      }
      connect.once('spawn', onSpawn)
      connect.once('error', onError)
    })
    connect.on('error', (error) => {
      this.log('warn', `Windows Sandbox window connection failed: ${safeErrorText(error)}`)
    })
    connect.once('exit', () => {
      if (this.connectProcess === connect) this.connectProcess = undefined
    })
    connect.unref()
  }

  /**
   * Wait briefly for the sandbox window client to exit after its sandbox stops,
   * then terminate the remaining client process.
   */
  async closeConnectProcess() {
    const connect = this.connectProcess
    if (connect === undefined || connect.exitCode !== null) {
      if (this.connectProcess === connect) this.connectProcess = undefined
      return
    }
    const exited = new Promise(resolve => connect.once('exit', resolve))
    const timedOut = await Promise.race([
      exited.then(() => false),
      delay(3000).then(() => true),
    ])
    if (timedOut) terminateProcessTree(connect)
    await Promise.race([exited, delay(3000)])
    if (this.connectProcess === connect) this.connectProcess = undefined
  }

  /**
   * Claim an adopted sandbox, preserving its run and token.
   * @param {Record<string, any>} state existing ready state.
   * @returns {Promise<Record<string, any>>} updated state.
   */
  async adoptState(state) {
    const next = {
      ...state,
      status: 'ready',
      ownerPid: process.pid,
      ownerInstanceId: this.instanceId,
      updatedAt: new Date().toISOString(),
      error: undefined,
    }
    await this.saveState(next)
    this.log('info', `Adopted the ready CUA sandbox ${state.sandboxId}.`)
    return next
  }

  /**
   * Reject a lifecycle change while another live Host owns the state.
   * @param {Record<string, any> | null} state current persisted state.
   */
  assertMayManage(state) {
    if (state?.ownerPid !== null && state?.ownerPid !== undefined
      && state.ownerPid !== process.pid && pidAlive(state.ownerPid)
      && state.ownerInstanceId !== this.instanceId) {
      throw new SandboxError('BUSY_OTHER_HOST', `Another DSH process (PID ${state.ownerPid}) owns the Windows Sandbox.`)
    }
  }

  /**
   * Start (or adopt) the stable named sandbox. Caller holds the lock.
   * @param {AbortSignal | undefined} signal cancellation.
   * @returns {Promise<Record<string, any>>} ready state.
   */
  async startLocked(signal) {
    this.setPhase('checking')
    signal?.throwIfAborted()
    const sandboxId = await this.getSandboxId()
    const state = await this.readState()
    this.assertMayManage(state)
    this.listCache = undefined
    const running = await this.listRunning(signal)
    if (state?.status === 'ready' && running.has(sandboxId)) {
      const token = await this.readToken(state)
      if (token !== undefined && await this.healthy(state, signal)) {
        if (state.ownerInstanceId !== this.instanceId) return this.adoptState(state)
        return state
      }
    }
    signal?.throwIfAborted()
    const runId = `${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`
    const runRoot = path.join(this.runsRoot, runId)
    let next = {
      version: VERSION,
      sandboxId,
      status: 'starting',
      phase: running.has(sandboxId) ? 'stopping' : 'preparing-runtime',
      runId,
      runRoot,
      ownerPid: process.pid,
      ownerInstanceId: this.instanceId,
      ip: null,
      port: this.port,
      memoryMB: this.memoryMB,
      network: this.network,
      startedAt: new Date().toISOString(),
      readyAt: null,
      updatedAt: new Date().toISOString(),
      error: undefined,
    }
    try {
      await this.saveState(next)
    } catch (error) {
      const message = safeErrorText(error)
      throw new SandboxError('START_FAILED', `Could not record the start attempt: ${message}`, error)
    }
    try {
      if (running.has(sandboxId)) {
        this.setPhase('stopping')
        await this.stopNamedSandbox(sandboxId, signal)
      }
      signal?.throwIfAborted()
      this.setPhase('preparing-runtime')
      if (!this.runtimeReady()) await this.prepareRuntime(signal)
      await this.prepareRunFiles(runRoot)
      this.setPhase('creating-sandbox')
      next = { ...next, phase: 'creating-sandbox', updatedAt: new Date().toISOString() }
      await this.saveState(next)
      const started = await this.startNamedSandbox(sandboxId, signal)
      if (started?.Id !== sandboxId) {
        throw new SandboxError('ID_MISMATCH', `Windows Sandbox returned an unexpected environment ID: ${String(started?.Id)}`)
      }
      const ip = await this.waitFor(async () => {
        const info = await this.wsb(['ip', '--id', sandboxId], { timeoutMs: 30000, signal })
        const networks = Array.isArray(info?.Networks) ? info.Networks : []
        for (const network of networks) {
          if (typeof network?.IpV4Address === 'string' && network.IpV4Address !== '') return network.IpV4Address
        }
        return undefined
      }, {
        timeoutMs: this.sandboxTimeoutMs,
        description: 'the sandbox IP address',
        phase: 'waiting-for-ip',
        signal,
      })
      next = { ...next, ip, phase: 'sharing-folders', updatedAt: new Date().toISOString() }
      await this.saveState(next)
      this.setPhase('sharing-folders')
      const shares = [
        { host: this.runtimeDir, guest: 'C:\\cua-worker\\runtime', write: false },
        { host: this.workerDir, guest: 'C:\\cua-worker\\guest', write: false },
        { host: path.join(runRoot, 'run'), guest: 'C:\\cua-worker\\run', write: false },
        { host: path.join(runRoot, 'out'), guest: GUEST_OUT_DIR, write: true },
      ]
      for (const share of shares) {
        const args = ['share', '--id', sandboxId, '-f', share.host, '-s', share.guest]
        if (share.write) args.push('--allow-write')
        await this.wsb(args, { timeoutMs: 60000, signal })
      }
      this.setPhase('opening-session')
      await this.openConnectProcess(sandboxId)
      await this.waitForExistingLogin(sandboxId, signal)
      this.setPhase('configuring-firewall')
      await this.guestCommand(
        sandboxId,
        'System',
        `netsh advfirewall firewall add rule name=dsh-cua-worker dir=in action=allow protocol=TCP localport=${this.port}`,
        'configuring the worker port',
        signal,
      )
      if (this.network === 'firewall') {
        for (const command of [
          'netsh advfirewall set allprofiles firewallpolicy blockinbound,blockoutbound',
          'netsh advfirewall firewall set rule name=all dir=out new enable=no',
          'reg add HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy /v VerifiedAndReputablePolicyState /t REG_DWORD /d 0 /f',
          'CiTool.exe --refresh --json',
        ]) {
          await this.guestCommand(sandboxId, 'System', command, 'applying the firewall profile', signal)
        }
      }
      this.setPhase('starting-worker')
      const launch = `cmd /c start /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\\cua-worker\\guest\\start-cua-worker.ps1 -Port ${this.port} -OutDir ${GUEST_OUT_DIR}`
      await this.guestCommand(sandboxId, 'ExistingLogin', launch, 'starting the CUA worker', signal)
      await this.waitFor(async () => {
        if (await this.healthy(next, signal)) return true
        return undefined
      }, {
        timeoutMs: this.workerTimeoutMs,
        description: 'the worker health endpoint',
        phase: 'waiting-for-worker',
        signal,
      })
      next = {
        ...next,
        status: 'ready',
        phase: 'ready',
        readyAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        error: undefined,
      }
      await this.saveState(next)
      this.log('info', `CUA sandbox ${sandboxId} is ready.`)
      return next
    } catch (error) {
      const message = safeErrorText(error)
      this.log('error', `CUA sandbox start failed: ${message}`)
      let cleanupError
      try {
        this.listCache = undefined
        if (await this.listRunning().then(ids => ids.has(sandboxId))) {
          await this.stopNamedSandbox(sandboxId)
        } else {
          await this.closeConnectProcess()
        }
      } catch (error) {
        cleanupError = safeErrorText(error)
        this.log('warn', `Could not clean up the failed sandbox start: ${cleanupError}`)
      }
      const cleanupConfirmed = cleanupError === undefined
      const failure = {
        ...next,
        status: 'failed',
        phase: 'failed',
        ownerPid: cleanupConfirmed ? null : process.pid,
        ownerInstanceId: cleanupConfirmed ? null : this.instanceId,
        updatedAt: new Date().toISOString(),
        error: cleanupConfirmed ? message : `${message} Cleanup could not be confirmed: ${cleanupError}`,
        cleanupError,
      }
      let stateError
      try {
        await this.saveState(failure)
      } catch (error) {
        stateError = safeErrorText(error)
        this.log('error', `Could not persist the failed sandbox state: ${stateError}`)
      }
      if (!cleanupConfirmed) {
        const suffix = stateError === undefined ? '' : ` The failed state could not be saved: ${stateError}`
        throw new SandboxError('START_CLEANUP_FAILED', `${failure.error}${suffix}`, error)
      }
      if (stateError !== undefined) {
        throw new SandboxError('START_STATE_FAILED', `${message} The failed state could not be saved: ${stateError}`, error)
      }
      throw error instanceof SandboxError ? error : new SandboxError('START_FAILED', message, error)
    }
  }

  /**
   * Stop the managed sandbox. Caller holds the lock.
   * @returns {Promise<Record<string, any>>} stopped state.
   */
  async stopLocked() {
    this.setPhase('stopping')
    const sandboxId = await this.getSandboxId()
    const state = await this.readState()
    this.assertMayManage(state)
    this.listCache = undefined
    const running = await this.listRunning()
    const target = state?.sandboxId || sandboxId
    if (typeof target === 'string' && running.has(target)) await this.stopNamedSandbox(target)
    const stopped = {
      version: VERSION,
      sandboxId,
      status: 'stopped',
      phase: 'stopped',
      ownerPid: null,
      ownerInstanceId: null,
      ip: null,
      port: this.port,
      memoryMB: this.memoryMB,
      network: this.network,
      runId: state?.runId ?? null,
      lastRunId: state?.runId ?? state?.lastRunId ?? null,
      readyAt: null,
      stoppedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      error: undefined,
    }
    await this.saveState(stopped)
    this.setPhase('stopped')
    return stopped
  }

  /**
   * Remove generated logs, tokens, and state when the managed sandbox is not running.
   * The stable sandbox UUID stays so the next start keeps the same named identity.
   * @returns {Promise<Record<string, any>>} cleaned snapshot state.
   */
  async cleanLocked() {
    this.setPhase('cleaning')
    const sandboxId = await this.getSandboxId()
    let state
    try {
      state = await this.readState()
    } catch (error) {
      // An unreadable or unsupported state must not prevent removing its files.
      state = null
      void error
    }
    if (state !== null) this.assertMayManage(state)
    this.listCache = undefined
    if ((await this.listRunning()).has(sandboxId)) {
      throw new SandboxError('SANDBOX_RUNNING', 'Stop the Windows Sandbox before cleaning its local state.')
    }
    await rm(this.runsRoot, { recursive: true, force: true })
    await rm(this.stateFile, { force: true })
    await rm(path.join(this.stateRoot, 'prepare-runtime.log'), { force: true })
    this.stateRevision += 1
    this.lastPreparation = undefined
    this.cleaned = true
    return { version: VERSION, sandboxId, status: 'stopped', phase: 'stopped', updatedAt: new Date().toISOString() }
  }

  /**
   * Dispatch a state-mutating action. Caller holds the operation slot.
   * @param {'start' | 'stop' | 'restart' | 'clean'} action chosen action.
   * @param {AbortSignal | undefined} signal cancellation.
   * @returns {Promise<Record<string, any>>} resulting state.
   */
  async executeAction(action, signal) {
    switch (action) {
      case 'start':
        return this.withLock('start', () => this.startLocked(signal))
      case 'stop':
        return this.withLock('stop', () => this.stopLocked())
      case 'restart':
        return this.withLock('restart', async () => {
          await this.stopLocked()
          return this.startLocked(signal)
        })
      case 'clean':
        return this.withLock('clean', () => this.cleanLocked())
      default:
        throw new SandboxError('INVALID_ACTION', `Unknown sandbox action: ${String(action)}`)
    }
  }

  /**
   * Begin one action asynchronously. Only one operation may be in flight.
   * @param {'start' | 'stop' | 'restart' | 'clean'} action chosen action.
   * @returns {Promise<Record<string, any>>} promise settled with the action result.
   */
  begin(action) {
    const phases = { start: 'starting', stop: 'stopping', restart: 'restarting', clean: 'cleaning' }
    return this.beginOperation(action, phases[action], signal => this.executeAction(action, signal))
  }

  /**
   * Install one operation slot and its abort controller. The slot remains set
   * until execution settles, including failure cleanup.
   * @param {string} action operation name.
   * @param {string} phase initial progress phase.
   * @param {(signal: AbortSignal) => Promise<any>} execute operation body.
   * @returns {Promise<any>} promise settled with the operation result.
   */
  beginOperation(action, phase, execute) {
    if (this.closed) throw new SandboxError('PLUGIN_DISPOSED', 'The Windows Sandbox plugin is shutting down.')
    if (this.operation !== null) {
      const labels = { start: 'starting', stop: 'stopping', restart: 'restarting', clean: 'cleaning', recover: 'recovering' }
      throw new SandboxError('BUSY', `The Windows Sandbox is already ${labels[this.operation.action] ?? 'working'}.`)
    }
    const op = {
      action,
      phase,
      startedAt: new Date().toISOString(),
    }
    const abort = new AbortController()
    this.operation = op
    this.stateRevision += 1
    this.currentAbort = abort
    const done = (async () => {
      try {
        return await execute(abort.signal)
      } finally {
        if (this.currentAbort === abort) this.currentAbort = undefined
        if (this.operation === op) {
          this.operation = null
          this.stateRevision += 1
        }
      }
    })()
    this.tail = done.then(() => undefined, () => undefined)
    done.catch(() => {})
    return done
  }

  /**
   * Stop the current operation, then stop a still-running managed sandbox. Used
   * when the owning DSH Host unloads or exits.
   * @returns {Promise<void>} settles after cleanup.
   */
  shutdown() {
    if (this.shutdownPromise !== undefined) return this.shutdownPromise
    this.shutdownPromise = (async () => {
      this.closed = true
      if (this.operation !== null && ['start', 'restart', 'recover'].includes(this.operation.action)) {
        this.currentAbort?.abort()
      }
      await this.tail
      if (this.cleaned) return
      if (this.operation !== null) return
      try {
        await this.beginInternalStop()
      } catch (error) {
        this.log('error', `Could not stop the CUA sandbox while unloading the plugin: ${safeErrorText(error)}`)
        throw error
      }
    })()
    return this.shutdownPromise
  }

  /**
   * Run a stop after shutdown marks the controller closed.
   * @returns {Promise<void>} settles after the state update.
   */
  async beginInternalStop() {
    const op = { action: 'stop', phase: 'stopping', startedAt: new Date().toISOString() }
    this.operation = op
    this.stateRevision += 1
    const abort = new AbortController()
    this.currentAbort = abort
    const done = this.executeAction('stop', abort.signal)
    this.tail = done.then(() => undefined, () => undefined)
    try {
      await done
    } finally {
      if (this.currentAbort === abort) this.currentAbort = undefined
      if (this.operation === op) {
        this.operation = null
        this.stateRevision += 1
      }
    }
  }

  /**
   * Inspect persisted state and, when this process may own it, reconnect to a
   * healthy leftover sandbox or retire stale state. Called once at plugin load.
   * @returns {Promise<{ adopted: boolean, stopped: boolean }>} recovery outcome.
   */
  recover() {
    if (this.closed || this.operation !== null) return Promise.resolve({ adopted: false, stopped: false })
    return this.beginOperation('recover', 'checking', signal => this.recoverLocked(signal))
  }

  /**
   * Reconcile a previous Host's state while holding the operation slot and the
   * cross-process lock. State and the running list are read inside the lock so
   * a concurrent action cannot be overwritten from an old snapshot.
   * @param {AbortSignal} signal cancellation from plugin disposal.
   * @returns {Promise<{ adopted: boolean, stopped: boolean }>} recovery outcome.
   */
  async recoverLocked(signal) {
    return this.withLock('recover', async () => {
      signal.throwIfAborted()
      const sandboxId = await this.getSandboxId()
      const state = await this.readState()
      if (state !== null && state.sandboxId !== undefined && state.sandboxId !== sandboxId) {
        return { adopted: false, stopped: false }
      }
      if (state?.ownerPid !== null && state?.ownerPid !== undefined
        && state.ownerPid !== process.pid && pidAlive(state.ownerPid)
        && state.ownerInstanceId !== this.instanceId) {
        return { adopted: false, stopped: false }
      }
      this.listCache = undefined
      const running = await this.listRunning(signal)
      const listed = running.has(sandboxId)
      if (state?.status === 'ready' && listed) {
        const token = await this.readToken(state)
        if (token !== undefined && await this.healthy(state, signal)) {
          signal.throwIfAborted()
          if (state.ownerInstanceId !== this.instanceId) await this.adoptState(state)
          return { adopted: state.ownerInstanceId !== this.instanceId, stopped: false }
        }
      }
      if (!listed && state === null) return { adopted: false, stopped: false }
      if (!listed && state !== null && state.status !== 'ready' && state.status !== 'starting') {
        return { adopted: false, stopped: false }
      }
      this.setPhase('stopping')
      if (listed) await this.stopNamedSandbox(sandboxId)
      await this.saveState({
        version: VERSION,
        sandboxId,
        status: 'stopped',
        phase: 'stopped',
        ownerPid: null,
        ownerInstanceId: null,
        ip: null,
        port: this.port,
        memoryMB: this.memoryMB,
        network: this.network,
        lastRunId: state?.runId ?? state?.lastRunId ?? null,
        stoppedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        error: undefined,
      })
      return { adopted: false, stopped: true }
    })
  }
}

export { VERSION as SANDBOX_STATE_VERSION }
