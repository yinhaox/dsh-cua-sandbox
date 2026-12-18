/**
 * Browser half of the Windows Sandbox plugin. It contributes a full management
 * page, a sidebar entry, and a small composer status strip. All operations go
 * through the package's authenticated Host routes; no Host code is duplicated
 * in the browser and no Harness Client package is imported at runtime.
 */

window.__ModuleLoader__.load({
  id: '@yinhaox/dsh-cua-sandbox',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'cuaSandbox'
    const PANEL_ID = 'cua-sandbox'
    const STATUS_ROUTE = '/cua-sandbox/status'
    const ACTION_ROUTE = '/cua-sandbox/action'
    const TOOL_NAMES = [
      'mcp__cua_sandbox__cua_get_api_reference',
      'mcp__cua_sandbox__cua_run_code',
      'mcp__cua_sandbox__cua_reset',
    ]

    const zh = {
      panel: 'Windows 沙盒',
      title: 'Windows 沙盒',
      subtitle: '由 Agent 按需启动的隔离 Windows 桌面。',
      statusHeading: '状态',
      statusIntro: '插件只管理这一个具名沙盒。',
      idLabel: '沙盒 ID',
      stateStopped: '待命',
      stateReady: '运行中',
      stateConnectingTools: '工具连接中',
      stateToolFailed: '工具连接失败',
      stateStarting: '正在启动',
      stateStopping: '正在停止',
      stateRestarting: '正在重启',
      stateCleaning: '正在清理',
      stateFailed: '需要处理',
      stateForeign: '由另一个 DSH 进程占用',
      stateUnknown: '未知状态',
      stateStale: '状态不可用',
      descStopped: '当前未启动；Agent 会在需要隔离桌面时自己启动它。',
      descReady: '沙盒正在运行，Agent 可以开始操作隔离桌面。',
      descConnectingTools: '沙盒正在运行，Agent 的 MCP 工具仍在连接，请稍候…',
      descToolFailed: '沙盒正在运行，但 Agent 的工具连接失败。请在下方重连工具。',
      descStarting: '正在准备隔离桌面。首次启动会先准备 worker 运行时。',
      descFailed: '上一次操作没有完成。错误信息保留在下方。',
      descForeign: '同一个状态目录正被另一个 DSH 进程管理；本进程只会查看状态。',
      descUnknown: '暂时无法确定沙盒状态，请稍后重试。',
      descStale: '无法读取最新状态，下面显示的是上一次结果，可能已经过期。',
      start: '启动沙盒',
      starting: '正在启动…',
      stop: '停止沙盒',
      confirmStop: '确认停止',
      stopConfirm: '停止会丢弃沙盒桌面的当前状态。',
      stopping: '正在停止…',
      restart: '重启沙盒',
      restarting: '正在重启…',
      retry: '再试一次',
      reconnect: '重连工具',
      reconnecting: '正在重连…',
      clean: '清理本地数据',
      cleaning: '正在清理…',
      cancel: '取消',
      confirmRestart: '确认重启',
      confirmClean: '确认清理',
      restartConfirm: '重启会丢弃沙盒桌面里的当前状态和文件，然后创建干净的沙盒。',
      cleanConfirm: '将删除旧运行日志、worker 令牌和本地状态文件。沙盒 ID 会保留。',
      autoPrepare: '运行时尚未准备：首次启动会自动下载并准备 worker 运行时。',
      phaseChecking: '正在检查当前状态…',
      phasePreparingRuntime: '正在准备 worker 运行时，首次启动需要下载依赖…',
      phaseCreatingSandbox: '正在创建 Windows 沙盒…',
      phaseWaitingForRelease: '正在等待上一个沙盒完全释放…',
      phaseWaitingForIp: '正在等待沙盒网络就绪…',
      phaseSharingFolders: '正在映射 worker 运行时和运行目录…',
      phaseOpeningSession: '正在打开沙盒的交互式会话…',
      phaseConfiguringFirewall: '正在配置沙盒的 worker 端口…',
      phaseStartingWorker: '正在沙盒内启动 CUA worker…',
      phaseWaitingForWorker: '正在等待 worker 健康检查通过…',
      phaseStopping: '正在关闭沙盒并释放资源…',
      phaseCleaning: '正在清理旧运行数据…',
      phaseStarting: '正在启动…',
      phaseRestarting: '正在重启…',
      phaseReady: '已就绪',
      errorTitle: '上一次操作失败',
      errorStatusTitle: '无法读取当前状态',
      errorUnknown: '无法完成操作，请稍后重试。',
      errorNetwork: '无法连接到 DSH 宿主，请确认 DSH 仍在运行。',
      toolsLabel: 'Agent 工具',
      toolsConnected: '已连接 · {count} 个工具',
      toolsConnecting: '正在连接 MCP 工具…',
      toolsReconnecting: '正在重连 MCP 工具（第 {attempt} 次）…',
      toolsFailed: 'MCP 工具连接失败',
      toolsUnmounted: '尚未连接',
      toolsStandby: '由 Agent 按需连接',
      toolsWaiting: '等待 worker…',
      toolsLoadFailed: '无法注册 MCP 工具',
      toolsUnavailable: '工具状态不可用',
      toolsUnknown: '状态未知',
      otherSome: '检测到 {count} 个不由此插件管理的 Windows 沙盒；它们不会被接管或停止。',
      dockStopped: '待命',
      dockReady: '运行中',
      dockConnectingTools: '工具连接中',
      dockToolFailed: '工具待处理',
      dockStarting: '正在启动',
      dockStopping: '正在停止',
      dockRestarting: '正在重启',
      dockCleaning: '正在清理',
      dockFailed: '需要处理',
      dockForeign: '被其他 DSH 进程占用',
      dockUnavailable: '状态不可用',
      dockAria: '打开 Windows 沙盒管理',
      detailsLoading: '正在读取状态…',
      agentShort: '交给 Agent 即可：需要时它会自己启动沙盒，并使用隔离桌面的 CUA 工具。',
      adminTitle: '管理操作',
      adminHint: '通常用不到。只有在排查问题或需要手动干预时，才展开这里。',
      refresh: '刷新状态',
    }
    const en = {
      panel: 'Windows Sandbox',
      title: 'Windows Sandbox',
      subtitle: 'An isolated Windows desktop the agent starts on demand.',
      statusHeading: 'Status',
      statusIntro: 'This plugin manages one named sandbox.',
      idLabel: 'Sandbox ID',
      stateStopped: 'Standby',
      stateReady: 'Running',
      stateConnectingTools: 'Connecting tools',
      stateToolFailed: 'Tools unavailable',
      stateStarting: 'Starting…',
      stateStopping: 'Stopping…',
      stateRestarting: 'Restarting…',
      stateCleaning: 'Cleaning…',
      stateFailed: 'Needs attention',
      stateForeign: 'Owned by another DSH process',
      stateUnknown: 'Unknown',
      stateStale: 'Status unavailable',
      descStopped: 'Not running. The agent starts it when a task needs an isolated desktop.',
      descReady: 'The sandbox is running and ready for the agent to operate the isolated desktop.',
      descConnectingTools: 'The sandbox is running; the agent’s MCP tools are still connecting…',
      descToolFailed: 'The sandbox is running, but its MCP tools failed to connect. Reconnect them below.',
      descStarting: 'The isolated desktop is being prepared. The first start also prepares the worker runtime.',
      descFailed: 'The last operation did not complete. The error is kept below.',
      descForeign: 'Another DSH process is managing this state directory. This process only observes it.',
      descUnknown: 'The sandbox state could not be determined. Try again shortly.',
      descStale: 'The latest status could not be read. The result below is from an earlier poll and may be out of date.',
      start: 'Start sandbox',
      starting: 'Starting…',
      stop: 'Stop sandbox',
      confirmStop: 'Stop',
      stopConfirm: 'Stopping discards the current guest desktop state.',
      stopping: 'Stopping…',
      restart: 'Restart sandbox',
      restarting: 'Restarting…',
      retry: 'Try again',
      reconnect: 'Reconnect tools',
      reconnecting: 'Reconnecting…',
      clean: 'Clean local data',
      cleaning: 'Cleaning…',
      cancel: 'Cancel',
      confirmRestart: 'Restart',
      confirmClean: 'Clean',
      restartConfirm: 'Restarting discards the current desktop and files, then creates a clean sandbox.',
      cleanConfirm: 'This deletes old run logs, worker tokens, and local state files. The sandbox ID is kept.',
      autoPrepare: 'The runtime is not prepared yet. The first start downloads and prepares the worker runtime automatically.',
      phaseChecking: 'Checking the current state…',
      phasePreparingRuntime: 'Preparing the worker runtime. The first start downloads packages…',
      phaseCreatingSandbox: 'Creating the Windows Sandbox…',
      phaseWaitingForRelease: 'Waiting for the previous sandbox to finish releasing…',
      phaseWaitingForIp: 'Waiting for the sandbox network…',
      phaseSharingFolders: 'Sharing the worker runtime and run directory…',
      phaseOpeningSession: 'Opening the interactive sandbox session…',
      phaseConfiguringFirewall: 'Configuring the worker port in the guest firewall…',
      phaseStartingWorker: 'Starting the CUA worker inside the sandbox…',
      phaseWaitingForWorker: 'Waiting for the worker health check…',
      phaseStopping: 'Shutting down the sandbox and releasing resources…',
      phaseCleaning: 'Removing old run data…',
      phaseStarting: 'Starting…',
      phaseRestarting: 'Restarting…',
      phaseReady: 'Ready',
      errorTitle: 'The last operation failed',
      errorStatusTitle: 'Could not read the current status',
      errorUnknown: 'The operation could not be completed. Try again shortly.',
      errorNetwork: 'Could not reach the DSH Host. Make sure DSH is still running.',
      toolsLabel: 'Agent tools',
      toolsConnected: 'Connected · {count} tools',
      toolsConnecting: 'Connecting the MCP tools…',
      toolsReconnecting: 'Reconnecting the MCP tools (attempt {attempt})…',
      toolsFailed: 'MCP tools failed to connect',
      toolsUnmounted: 'Not connected',
      toolsStandby: 'Connected when the agent starts it',
      toolsWaiting: 'Waiting for the worker…',
      toolsLoadFailed: 'Could not register the MCP tools',
      toolsUnavailable: 'Tool status unavailable',
      toolsUnknown: 'Unknown',
      otherSome: '{count} Windows Sandbox(es) are running outside this plugin. They are never adopted or stopped.',
      dockStopped: 'Standby',
      dockReady: 'Running',
      dockConnectingTools: 'Connecting tools',
      dockToolFailed: 'Tools need attention',
      dockStarting: 'Starting',
      dockStopping: 'Stopping',
      dockRestarting: 'Restarting',
      dockCleaning: 'Cleaning',
      dockFailed: 'Needs attention',
      dockForeign: 'In use by another DSH process',
      dockUnavailable: 'Status unavailable',
      dockAria: 'Open Windows Sandbox management',
      detailsLoading: 'Loading status…',
      agentShort: 'Hand it to the agent: it starts the sandbox when needed and uses the isolated desktop’s CUA tools.',
      adminTitle: 'Admin actions',
      adminHint: 'Usually unnecessary. Expand this only for troubleshooting or manual intervention.',
      refresh: 'Refresh',
    }

    /**
     * Best-effort translation for callers without the slot-supplied helper.
     * @param {string} key dictionary key.
     * @param {Record<string, unknown>} [params] interpolation values.
     * @returns {string} localized text.
     */
    function fallbackText(key, params) {
      let value = en[key] ?? key
      if (params !== undefined) {
        for (const [name, replacement] of Object.entries(params)) {
          value = value.split(`{${name}}`).join(String(replacement))
        }
      }
      return value
    }

    /**
     * Read the Host's JSON route reply and normalize both success and failure.
     * @param {Response} response fetch response.
     * @returns {Promise<any>} decoded payload.
     */
    async function readPayload(response) {
      let payload
      try {
        payload = await response.json()
      } catch {
        throw Object.assign(new Error('INVALID_RESPONSE'), { code: 'INVALID_RESPONSE' })
      }
      if (payload?.ok === true) return payload.value
      throw Object.assign(new Error(payload?.error?.message || 'REQUEST_FAILED'), {
        code: payload?.error?.code || 'REQUEST_FAILED',
        value: payload?.value,
      })
    }

    /**
     * Read one current status snapshot from the Host.
     * @param {AbortSignal} [signal] cancellation.
     * @returns {Promise<any>} snapshot.
     */
    async function loadStatus(signal) {
      const response = await fetch(STATUS_ROUTE, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal,
      })
      return readPayload(response)
    }

    /**
     * Send one lifecycle action to the Host.
     * @param {string} action action key.
     * @returns {Promise<any>} snapshot immediately after the action starts.
     */
    async function sendAction(action) {
      const response = await fetch(ACTION_ROUTE, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      return readPayload(response)
    }

    /**
     * One polling source for the page and composer strip. Subscribers share a
     * snapshot, timer, and in-flight request; polling stops while no component
     * is mounted or the page is hidden.
     * @returns {{ getState: Function, subscribe: Function, act: Function, refresh: Function, clearNotice: Function }} store.
     */
    function createStatusStore() {
      let state = { snapshot: null, error: null, pending: null, notice: null }
      const listeners = new Set()
      let active = false
      let timer
      let activeFetch
      let loadSeq = 0

      const publish = (patch) => {
        state = { ...state, ...patch }
        for (const listener of listeners) listener(state)
      }

      const stamp = (snapshot) => snapshot === null
        ? ''
        : [snapshot.updatedAt, snapshot.runId, snapshot.status, snapshot.operation?.action,
            snapshot.operation?.phase, snapshot.operation?.startedAt, snapshot.mcp?.state].join('|')

      const interval = () => {
        if (state.pending !== null || state.snapshot?.operation) return 1200
        if (state.error !== null) return 3000
        const mcp = state.snapshot?.mcp?.state
        if (state.snapshot === null || mcp === 'connecting' || mcp === 'reconnecting'
          || mcp === 'starting' || mcp === 'unmounted') return 2000
        return 5000
      }

      const clearTimer = () => {
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
      }

      const schedule = () => {
        clearTimer()
        if (!active || (typeof document !== 'undefined' && document.hidden)) return
        timer = setTimeout(() => {
          timer = undefined
          void load()
        }, interval())
      }

      async function load() {
        if (!active) return
        clearTimer()
        const controller = new AbortController()
        activeFetch?.abort()
        activeFetch = controller
        const seq = ++loadSeq
        try {
          const next = await loadStatus(controller.signal)
          if (!active || seq !== loadSeq) return
          const notice = stamp(next) === stamp(state.snapshot) ? state.notice : null
          publish({ snapshot: next, error: null, notice })
        } catch (loadError) {
          if (controller.signal.aborted || !active || seq !== loadSeq) return
          publish({ error: loadError })
        } finally {
          if (activeFetch === controller) {
            activeFetch = undefined
            if (active) schedule()
          }
        }
      }

      const act = async (action) => {
        if (state.pending !== null) return
        publish({ pending: action, notice: null })
        let actionFailure = null
        try {
          const next = await sendAction(action)
          publish({ snapshot: next, error: null })
          if (active) await load()
        } catch (actionError) {
          actionFailure = actionError
          if (actionError?.value !== undefined) publish({ snapshot: actionError.value })
          if (active) await load()
        } finally {
          publish({
            pending: null,
            notice: actionFailure === null
              ? null
              : actionFailure?.message || fallbackText('errorUnknown'),
          })
        }
      }

      const refresh = () => {
        publish({ notice: null })
        return active ? load() : Promise.resolve()
      }

      const clearNotice = () => {
        if (state.notice !== null) publish({ notice: null })
      }

      const onVisibility = () => {
        if (!active) return
        if (document.hidden) {
          clearTimer()
          activeFetch?.abort()
          activeFetch = undefined
          loadSeq += 1
        } else {
          void load()
        }
      }

      const subscribe = (listener) => {
        listeners.add(listener)
        if (!active) {
          active = true
          if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
          void load()
        }
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0) {
            active = false
            clearTimer()
            activeFetch?.abort()
            activeFetch = undefined
            loadSeq += 1
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
          }
        }
      }

      return { getState: () => state, subscribe, act, refresh, clearNotice }
    }

    /**
     * Subscribe a component to the shared status store.
     * @param {ReturnType<typeof createStatusStore>} store shared store.
     * @returns {{ snapshot: any, error: Error | null, pending: string | null, notice: string | null, act: Function, refresh: Function, clearNotice: Function }} subscription view.
     */
    function useSandbox(store) {
      const [state, setState] = useState(() => store.getState())
      useEffect(() => store.subscribe(setState), [store])
      return {
        snapshot: state.snapshot,
        error: state.error,
        pending: state.pending,
        notice: state.notice,
        act: store.act,
        refresh: store.refresh,
        clearNotice: store.clearNotice,
      }
    }

    /**
     * Derive the visible state from a snapshot.
     * @param {any} snapshot status snapshot, possibly null.
     * @returns {{ key: string, tone: 'idle' | 'success' | 'warn' | 'error' | 'active', label: string, description: string }}
     */
    function describe(snapshot, t) {
      if (snapshot === null) {
        return { key: 'unknown', tone: 'idle', label: t('stateUnknown'), description: t('detailsLoading') }
      }
      if (snapshot.operation) {
        const action = snapshot.operation.action
        if (action === 'checking') return { key: 'checking', tone: 'active', label: t('stateStarting'), description: t('phaseChecking') }
        if (action === 'start') return { key: 'starting', tone: 'active', label: t('stateStarting'), description: t('phaseStarting') }
        if (action === 'stop') return { key: 'stopping', tone: 'warn', label: t('stateStopping'), description: t('phaseStopping') }
        if (action === 'restart') return { key: 'restarting', tone: 'active', label: t('stateRestarting'), description: t('phaseRestarting') }
        if (action === 'clean') return { key: 'cleaning', tone: 'warn', label: t('stateCleaning'), description: t('phaseCleaning') }
      }
      if (snapshot.owner?.foreign) {
        return { key: 'foreign', tone: 'warn', label: t('stateForeign'), description: t('descForeign') }
      }
      if (snapshot.status === 'ready') {
        const mcpState = snapshot.mcp?.state
        if (mcpState === 'connected') return { key: 'ready', tone: 'success', label: t('stateReady'), description: t('descReady') }
        if (mcpState === 'connecting' || mcpState === 'reconnecting' || mcpState === 'starting' || mcpState === 'unmounted' || mcpState === undefined) {
          return { key: 'connecting-tools', tone: 'active', label: t('stateConnectingTools'), description: t('descConnectingTools') }
        }
        return { key: 'tool-failed', tone: 'error', label: t('stateToolFailed'), description: t('descToolFailed') }
      }
      if (snapshot.status === 'starting') return { key: 'starting', tone: 'active', label: t('stateStarting'), description: t('descStarting') }
      if (snapshot.status === 'failed') return { key: 'failed', tone: 'error', label: t('stateFailed'), description: t('descFailed') }
      if (snapshot.status === 'stopped') return { key: 'stopped', tone: 'idle', label: t('stateStopped'), description: t('descStopped') }
      return { key: snapshot.status || 'unknown', tone: 'idle', label: t('stateUnknown'), description: t('descUnknown') }
    }

    /**
     * Translate an operation phase to its visible progress string.
     * @param {string | undefined} phase phase key from the Host.
     * @param {any} t translate function.
     * @returns {string} progress text.
     */
    function phaseText(phase, t) {
      const keys = {
        'checking': 'phaseChecking',
        'preparing-runtime': 'phasePreparingRuntime',
        'creating-sandbox': 'phaseCreatingSandbox',
        'waiting-for-release': 'phaseWaitingForRelease',
        'waiting-for-ip': 'phaseWaitingForIp',
        'sharing-folders': 'phaseSharingFolders',
        'opening-session': 'phaseOpeningSession',
        'configuring-firewall': 'phaseConfiguringFirewall',
        'starting-worker': 'phaseStartingWorker',
        'waiting-for-worker': 'phaseWaitingForWorker',
        'stopping': 'phaseStopping',
        'cleaning': 'phaseCleaning',
        'starting': 'phaseStarting',
        'restarting': 'phaseRestarting',
        'ready': 'phaseReady',
      }
      return t(keys[phase] ?? 'phaseStarting')
    }

    /**
     * Describe the MCP registration state.
     * @param {any} mcp mcp status object.
     * @param {any} t translate function.
     * @returns {string} label.
     */
    function mcpLabel(mcp, t) {
      if (!mcp) return t('toolsUnmounted')
      if (mcp.state === 'connected') return t('toolsConnected', { count: String(mcp.toolCount ?? 0) })
      if (mcp.state === 'connecting' || mcp.state === 'starting') return mcp.attempt ? t('toolsReconnecting', { attempt: String(mcp.attempt) }) : t('toolsConnecting')
      if (mcp.state === 'reconnecting') return t('toolsReconnecting', { attempt: String(mcp.attempt ?? '') })
      if (mcp.state === 'failed') return t('toolsFailed')
      if (mcp.state === 'load-failed') return t('toolsLoadFailed')
      if (mcp.state === 'unavailable') return t('toolsUnavailable')
      if (mcp.state === 'unmounted') return t('toolsUnmounted')
      if (mcp.state === 'disabled' || mcp.state === 'closed') return t('toolsUnmounted')
      if (mcp.state === 'waiting-credentials' || mcp.state === 'waiting-authorization') return t('toolsWaiting')
      return t('toolsUnknown')
    }

    /** Inline SVG mark used in the page, sidebar, and composer strip. */
    function SandboxGlyph({ size = 18 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      },
        h('rect', { x: 3.2, y: 4.5, width: 17.6, height: 13.2, rx: 2.6 }),
        h('path', { d: 'M3.2 8.9h17.6M8.5 4.5v13.2' }),
        h('path', { d: 'M15.9 11.2h1.2v2.4h-1.2z', fill: 'currentColor', stroke: 'none', opacity: 0.7 }),
      )
    }

    /** Small inline arrow used by action buttons and the dock. */
    function ArrowGlyph({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
      }, h('path', { d: 'M3 8h10M9 4l4 4-4 4' }))
    }

    /** Inline spinner for running operations. */
    function Spinner() {
      return h('span', { className: 'cua-sandbox-spin', 'aria-hidden': true })
    }

    /** Visual status dot. */
    function Dot({ tone }) {
      return h('span', { className: `cua-sandbox-dot cua-sandbox-dot--${tone}`, 'aria-hidden': true })
    }

    const CSS = `
.cua-sandbox-page {
  height: 100%;
  overflow: auto;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
.cua-sandbox-page *, .cua-sandbox-dock * { box-sizing: border-box; }
.cua-sandbox-page__inner {
  width: 100%;
  max-width: 920px;
  margin: 0 auto;
  padding: 36px 32px 72px;
}
.cua-sandbox-hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.cua-sandbox-eyebrow { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; letter-spacing: .02em; }
.cua-sandbox-title { margin: 0 0 8px; font-size: 28px; line-height: 1.2; font-weight: 500; letter-spacing: -.02em; }
.cua-sandbox-subtitle { margin: 0; max-width: 62ch; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 1.65; }
.cua-sandbox-hero-mark { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 15px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-brand-primary); }
.cua-sandbox-card { padding: 24px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.cua-sandbox-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
.cua-sandbox-card h2 { margin: 0 0 6px; font-size: 16px; line-height: 1.4; font-weight: 500; }
.cua-sandbox-card p { margin: 0; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.cua-sandbox-badge { display: inline-flex; align-items: center; gap: 8px; flex: none; max-width: 100%; padding: 6px 11px; border-radius: 999px; background: color-mix(in srgb, currentColor 10%, transparent); font-size: 12px; font-weight: 500; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cua-sandbox-tone--idle { color: var(--dsw-alias-label-secondary); }
.cua-sandbox-tone--success { color: var(--dsw-alias-state-success-primary); }
.cua-sandbox-tone--warn { color: var(--dsw-alias-state-warn-primary); }
.cua-sandbox-tone--error { color: var(--dsw-alias-state-error-primary); }
.cua-sandbox-tone--active { color: var(--dsw-alias-brand-primary); }
.cua-sandbox-dot { display: inline-block; width: 7px; height: 7px; flex: none; border-radius: 50%; background: currentColor; }
.cua-sandbox-state-desc { margin: 16px 0 0; }
.cua-sandbox-identity { display: grid; grid-template-columns: 110px minmax(0, 1fr); align-items: start; gap: 10px 16px; margin-top: 20px; padding-top: 18px; border-top: 1px solid var(--dsw-alias-border-l1); }
.cua-sandbox-label { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.cua-sandbox-id { display: block; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-primary); }
.cua-sandbox-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.cua-sandbox-operation { display: flex; align-items: center; gap: 10px; margin-top: 16px; padding: 11px 13px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.cua-sandbox-progress { height: 3px; margin-top: 10px; overflow: hidden; border-radius: 99px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, transparent); }
.cua-sandbox-progress > span { display: block; width: 38%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); animation: cua-sandbox-indeterminate 1.25s ease-in-out infinite; }
@keyframes cua-sandbox-indeterminate { 0% { transform: translateX(-110%); } 100% { transform: translateX(310%); } }
.cua-sandbox-spin { display: inline-block; width: 12px; height: 12px; flex: none; border: 2px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor; border-radius: 50%; animation: cua-sandbox-spin .8s linear infinite; }
@keyframes cua-sandbox-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .cua-sandbox-spin, .cua-sandbox-progress > span { animation: none; } }
.cua-sandbox-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 20px; }
.cua-sandbox-button { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 6px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 500; line-height: 1.4; cursor: pointer; }
.cua-sandbox-button:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.cua-sandbox-button:focus-visible, .cua-sandbox-dock__button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.cua-sandbox-button:disabled { cursor: not-allowed; opacity: .42; }
.cua-sandbox-button--primary { border-color: transparent; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.cua-sandbox-button--primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: .9; }
.cua-sandbox-button--quiet { border-color: transparent; color: var(--dsw-alias-label-secondary); }
.cua-sandbox-inline-action { min-height: 26px; padding: 2px 8px; border-radius: 7px; font-size: 12px; }
.cua-sandbox-confirm { margin-top: 14px; padding: 13px 15px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-2); }
.cua-sandbox-confirm p { margin: 0 0 11px; }
.cua-sandbox-alert { display: flex; align-items: flex-start; gap: 10px; margin-top: 16px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, transparent); border-radius: 11px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.55; }
.cua-sandbox-alert__title { display: block; margin-bottom: 3px; color: var(--dsw-alias-state-error-primary); font-weight: 500; }
.cua-sandbox-alert__text { overflow-wrap: anywhere; white-space: pre-wrap; }
.cua-sandbox-hint-line { margin-top: 12px; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 1.55; }
.cua-sandbox-agent { display: flex; align-items: flex-start; gap: 12px; margin-top: 18px; padding: 14px 16px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); border-radius: 12px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.cua-sandbox-agent__icon { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); }
.cua-sandbox-agent__title { margin: 0 0 3px; font-size: 13px; line-height: 1.5; font-weight: 500; }
.cua-sandbox-agent__body { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.cua-sandbox-agent__hint { margin-top: 7px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-primary); }
.cua-sandbox-admin { margin-top: 16px; }
.cua-sandbox-admin > summary { width: fit-content; padding: 3px 0; border-radius: 5px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; cursor: pointer; }
.cua-sandbox-admin > summary:hover { color: var(--dsw-alias-label-primary); }
.cua-sandbox-admin > summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.cua-sandbox-admin__body { margin-top: 10px; }
.cua-sandbox-admin__body > p { margin: 0 0 10px; }
.cua-sandbox-facts { margin-top: 16px; padding: 2px 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.cua-sandbox-fact { display: grid; grid-template-columns: 170px minmax(0, 1fr); align-items: start; gap: 10px 20px; padding: 14px 20px; border-top: 1px solid var(--dsw-alias-border-l1); }
.cua-sandbox-fact:first-child { border-top: 0; }
.cua-sandbox-fact__value { min-width: 0; font-size: 13px; line-height: 1.6; }
.cua-sandbox-fact__title { font-size: 13px; line-height: 1.6; font-weight: 500; }
.cua-sandbox-fact__sub { margin-top: 3px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.cua-sandbox-code { display: inline-block; max-width: 100%; margin: 3px 5px 3px 0; padding: 2px 6px; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace; font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
.cua-sandbox-toolstate { color: var(--dsw-alias-label-secondary); }
.cua-sandbox-toolstate--ok { color: var(--dsw-alias-state-success-primary); }
.cua-sandbox-toolstate--bad { color: var(--dsw-alias-state-error-primary); }
.cua-sandbox-other-ids { margin-top: 5px; display: flex; flex-wrap: wrap; gap: 4px; }
.cua-sandbox-inline-code { overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.cua-sandbox-sections { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 16px; }
.cua-sandbox-section { padding: 20px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; }
.cua-sandbox-section h2 { margin: 0 0 11px; font-size: 14px; font-weight: 500; }
.cua-sandbox-section ul { display: grid; gap: 9px; margin: 0; padding-left: 18px; }
.cua-sandbox-section li { padding-left: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.65; }
.cua-sandbox-footer-note { margin-top: 22px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.cua-sandbox-dock { display: flex; justify-content: flex-end; padding: 6px 2px 0; }
.cua-sandbox-dock__wrap { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
.cua-sandbox-dock__button { appearance: none; display: inline-flex; align-items: center; gap: 7px; max-width: 100%; min-height: 28px; padding: 4px 9px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1.5; cursor: pointer; }
.cua-sandbox-dock__button:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.cua-sandbox-dock__name { color: var(--dsw-alias-label-secondary); }
.cua-sandbox-dock__state { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--dsw-alias-label-primary); }
.cua-sandbox-dock__sep { color: var(--dsw-alias-label-secondary); opacity: .55; }
.cua-sandbox-dock__cue { display: inline-flex; flex: none; color: var(--dsw-alias-label-secondary); opacity: .6; }
.cua-sandbox-empty { padding: 8px 0; color: var(--dsw-alias-label-secondary); font-size: 13px; }
@media (max-width: 720px) {
  .cua-sandbox-page__inner { padding: 24px 18px 56px; }
  .cua-sandbox-hero-mark { display: none; }
  .cua-sandbox-card { padding: 18px; }
  .cua-sandbox-card-head { display: block; }
  .cua-sandbox-badge { margin-top: 12px; }
  .cua-sandbox-identity { grid-template-columns: 1fr; gap: 3px; }
  .cua-sandbox-fact { grid-template-columns: 1fr; gap: 4px; padding: 13px 16px; }
  .cua-sandbox-sections { grid-template-columns: 1fr; }
}
.cua-sandbox-page__inner { max-width: 760px; padding: 32px 28px 56px; }
.cua-sandbox-title { margin-bottom: 6px; font-size: 26px; }
.cua-sandbox-toolsline { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.cua-sandbox-agent--compact { align-items: center; margin-top: 14px; padding: 10px 12px; }
.cua-sandbox-agent--compact .cua-sandbox-agent__icon { width: 24px; height: 24px; border-radius: 7px; }
.cua-sandbox-agent__text { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.cua-sandbox-admin__foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; }
@media (max-width: 720px) {
  .cua-sandbox-page__inner { padding: 20px 16px 44px; }
}
`

    /**
     * Shared status badge.
     * @param {{ tone: string, label: string }} props badge state.
     */
    function StatusBadge({ tone, label }) {
      return h('span', { className: `cua-sandbox-badge cua-sandbox-tone--${tone}` }, h(Dot, { tone }), h('span', null, label))
    }

    /**
     * Full management page.
     * @param {any} props slot props and the injected open callback.
     */
    function SandboxPage(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackText
      const { snapshot, error, pending, notice, act, refresh, clearNotice } = useSandbox(props.statusStore)
      const [confirm, setConfirm] = useState(null)
      const description = error !== null
        ? { key: 'stale', tone: 'warn', label: t('stateStale'), description: t('descStale') }
        : describe(snapshot, t)
      const busy = pending !== null || Boolean(snapshot?.operation)
      const trustworthy = error === null
      const foreign = snapshot?.owner?.foreign === true
      const ready = snapshot?.status === 'ready'
      const stopped = snapshot?.status === 'stopped'
      const failed = snapshot?.status === 'failed'
      const canStart = trustworthy && !snapshot?.stateError && (stopped || failed)
        && !busy && !foreign && snapshot?.wsbAvailable !== false
      const canStop = trustworthy && ready && !busy && !foreign
      const canRestart = trustworthy && ready && !busy && !foreign
      const canClean = trustworthy && (stopped || failed) && !busy && !foreign
        && snapshot?.wsbAvailable !== false && snapshot?.listed !== true
      const mcpBad = trustworthy && ready && snapshot?.mcp !== undefined
        && !['connected', 'connecting', 'reconnecting', 'starting'].includes(snapshot.mcp.state)
      const mcpTone = snapshot?.mcp?.state === 'connected' ? 'ok' : snapshot?.mcp?.state === 'failed' || snapshot?.mcp?.state === 'load-failed' ? 'bad' : ''
      const toolsOnDemand = snapshot?.status === 'stopped' && !snapshot?.operation && (snapshot?.mcp?.state === 'unmounted' || snapshot?.mcp?.state === undefined)
      const confirmBasis = snapshot === null
        ? ''
        : [snapshot.runId, snapshot.updatedAt, snapshot.operation?.action,
            snapshot.operation?.startedAt, snapshot.owner?.foreign].join('|')

      useEffect(() => {
        setConfirm(null)
      }, [confirmBasis, trustworthy])

      const choose = (next) => {
        clearNotice()
        if (next === 'stop' || next === 'restart' || next === 'clean') {
          setConfirm(next)
        } else {
          setConfirm(null)
          void act(next)
        }
      }

      return h('div', { className: 'cua-sandbox-page' },
        h('style', null, CSS),
        h('div', { className: 'cua-sandbox-page__inner' },
          h('header', { className: 'cua-sandbox-hero' },
            h('div', null,
              h('h1', { className: 'cua-sandbox-title' }, t('title')),
              h('p', { className: 'cua-sandbox-subtitle' }, t('subtitle')),
            ),
          ),
          h('section', { className: 'cua-sandbox-card', 'aria-labelledby': 'cua-sandbox-card-title' },
            h('div', { className: 'cua-sandbox-card-head' },
              h('div', null,
                h('h2', { id: 'cua-sandbox-card-title' }, t('statusHeading')),
                h('p', null, t('statusIntro')),
              ),
              snapshot === null && error === null
                ? h('span', { className: 'cua-sandbox-badge cua-sandbox-tone--idle' }, h(Spinner), h('span', null, t('detailsLoading')))
                : h(StatusBadge, { tone: description.tone, label: description.label }),
            ),
            snapshot === null && error === null
              ? null
              : h('p', { className: 'cua-sandbox-state-desc cua-sandbox-muted' }, description.description),
            error === null
              ? null
              : h('div', { className: 'cua-sandbox-alert', role: 'alert' },
                  h('div', null,
                    h('span', { className: 'cua-sandbox-alert__title' }, t('errorStatusTitle')),
                    h('span', { className: 'cua-sandbox-alert__text' }, typeof error?.message === 'string' && error.message !== '' ? error.message : t('errorNetwork')),
                  ),
                ),
            snapshot !== null
              ? h('div', { className: 'cua-sandbox-identity' },
                  h('span', { className: 'cua-sandbox-label' }, t('idLabel')),
                  h('code', { className: 'cua-sandbox-id' }, snapshot.sandboxId || '—'),
                )
              : null,
            snapshot?.operation
              ? h('div', null,
                  h('div', { className: 'cua-sandbox-operation', role: 'status', 'aria-live': 'polite' },
                    h(Spinner),
                    h('span', null, phaseText(snapshot.operation.phase, t)),
                  ),
                  h('div', { className: 'cua-sandbox-progress', 'aria-hidden': true }, h('span')),
                )
              : null,
            snapshot?.runtime?.ready === false
              ? h('div', { className: 'cua-sandbox-hint-line' }, t('autoPrepare'))
              : null,
            notice !== null
              ? h('div', { className: 'cua-sandbox-alert', role: 'alert' },
                  h('div', null,
                    h('span', { className: 'cua-sandbox-alert__title' }, t('errorTitle')),
                    h('span', { className: 'cua-sandbox-alert__text' }, notice),
                  ),
                )
              : null,
            snapshot?.lastError && !notice
              ? h('div', { className: 'cua-sandbox-alert', role: 'alert' },
                  h('div', null,
                    h('span', { className: 'cua-sandbox-alert__title' }, t('errorTitle')),
                    h('span', { className: 'cua-sandbox-alert__text' }, snapshot.lastError),
                  ),
                )
              : null,
            snapshot !== null && snapshot.wsbAvailable === false
              ? h('div', { className: 'cua-sandbox-hint-line' }, snapshot.wsbError || t('errorUnknown'))
              : null,
            snapshot === null
              ? null
              : h('div', { className: 'cua-sandbox-toolsline' },
                  h('span', { className: 'cua-sandbox-label' }, t('toolsLabel')),
                  h('span', { className: `cua-sandbox-toolstate cua-sandbox-toolstate--${mcpTone}`, title: TOOL_NAMES.join('\n') }, toolsOnDemand ? t('toolsStandby') : mcpLabel(snapshot.mcp, t)),
                  mcpBad
                    ? h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-inline-action', disabled: busy || foreign, onClick: () => { void act('reconnect') } }, pending === 'reconnect' ? h(Spinner) : null, pending === 'reconnect' ? t('reconnecting') : t('reconnect'))
                    : null,
                ),
            snapshot?.mcp?.lastError
              ? h('div', { className: 'cua-sandbox-fact__sub', style: { overflowWrap: 'anywhere', marginTop: '4px' } }, snapshot.mcp.lastError)
              : null,
            snapshot?.otherSandboxes?.length
              ? h('div', { className: 'cua-sandbox-hint-line' }, t('otherSome', { count: String(snapshot.otherSandboxes.length) }))
              : null,
            h('div', { className: 'cua-sandbox-agent cua-sandbox-agent--compact' },
              h('div', { className: 'cua-sandbox-agent__icon' }, h(SandboxGlyph, { size: 16 })),
              h('div', { className: 'cua-sandbox-agent__text' }, t('agentShort')),
            ),
            h('details', { className: 'cua-sandbox-admin' },
              h('summary', null, t('adminTitle')),
              h('div', { className: 'cua-sandbox-admin__body' },
                h('p', { className: 'cua-sandbox-muted' }, t('adminHint')),
                confirm === null
                  ? h('div', { className: 'cua-sandbox-actions', style: { marginTop: '0' } },
                      canStart
                        ? h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--primary', disabled: busy || foreign, onClick: () => { choose('start') } }, busy ? h(Spinner) : null, failed ? t('retry') : t('start'))
                        : null,
                      canStop
                        ? h('button', { type: 'button', className: 'cua-sandbox-button', onClick: () => { choose('stop') } }, t('stop'))
                        : null,
                      canRestart
                        ? h('button', { type: 'button', className: 'cua-sandbox-button', onClick: () => { choose('restart') } }, t('restart'))
                        : null,
                      canClean
                        ? h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--quiet', onClick: () => { choose('clean') } }, t('clean'))
                        : null,
                    )
                  : null,
                confirm === 'stop'
                  ? h('div', { className: 'cua-sandbox-confirm', role: 'group', 'aria-label': t('stop'), 'aria-describedby': 'cua-sandbox-confirm-stop' },
                      h('p', { id: 'cua-sandbox-confirm-stop', className: 'cua-sandbox-muted' }, t('stopConfirm')),
                      h('div', { className: 'cua-sandbox-actions', style: { marginTop: '0' } },
                        h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--primary', disabled: !canStop, onClick: () => { setConfirm(null); void act('stop') } }, t('confirmStop')),
                        h('button', { type: 'button', className: 'cua-sandbox-button', autoFocus: true, onClick: () => setConfirm(null) }, t('cancel')),
                      ),
                    )
                  : null,
                confirm === 'restart'
                  ? h('div', { className: 'cua-sandbox-confirm', role: 'group', 'aria-label': t('restart'), 'aria-describedby': 'cua-sandbox-confirm-restart' },
                      h('p', { id: 'cua-sandbox-confirm-restart', className: 'cua-sandbox-muted' }, t('restartConfirm')),
                      h('div', { className: 'cua-sandbox-actions', style: { marginTop: '0' } },
                        h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--primary', disabled: !canRestart, onClick: () => { setConfirm(null); void act('restart') } }, t('confirmRestart')),
                        h('button', { type: 'button', className: 'cua-sandbox-button', autoFocus: true, onClick: () => setConfirm(null) }, t('cancel')),
                      ),
                    )
                  : null,
                confirm === 'clean'
                  ? h('div', { className: 'cua-sandbox-confirm', role: 'group', 'aria-label': t('clean'), 'aria-describedby': 'cua-sandbox-confirm-clean' },
                      h('p', { id: 'cua-sandbox-confirm-clean', className: 'cua-sandbox-muted' }, t('cleanConfirm')),
                      h('div', { className: 'cua-sandbox-actions', style: { marginTop: '0' } },
                        h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--primary', disabled: !canClean, onClick: () => { setConfirm(null); void act('clean') } }, t('confirmClean')),
                        h('button', { type: 'button', className: 'cua-sandbox-button', autoFocus: true, onClick: () => setConfirm(null) }, t('cancel')),
                      ),
                    )
                  : null,
                h('div', { className: 'cua-sandbox-admin__foot' },
                  h('code', { className: 'cua-sandbox-inline-code' }, snapshot?.paths?.stateRoot || '—'),
                  h('button', { type: 'button', className: 'cua-sandbox-button cua-sandbox-button--quiet', style: { minHeight: '26px', padding: '2px 6px', fontSize: '12px' }, onClick: () => { void refresh() }, disabled: busy }, h(ArrowGlyph, { size: 13 }), t('refresh')),
                ),
              ),
            ),
          ),
        ),
      )
    }

    /**
     * Compact composer strip that opens the status page. Starting the sandbox
     * stays with the agent's tools; the strip is a passive status indicator.
     * @param {any} props slot props plus the injected open callback.
     */
    function SandboxDock(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackText
      const { snapshot, error, pending } = useSandbox(props.statusStore)
      const description = error !== null
        ? { key: 'stale', tone: 'warn', label: t('stateStale'), description: t('descStale') }
        : describe(snapshot, t)
      const dockLabels = {
        stopped: 'dockStopped', ready: 'dockReady', starting: 'dockStarting', stopping: 'dockStopping',
        restarting: 'dockRestarting', cleaning: 'dockCleaning', failed: 'dockFailed', foreign: 'dockForeign',
        'connecting-tools': 'dockConnectingTools', 'tool-failed': 'dockToolFailed',
      }
      const key = description.key
      let label
      if (error !== null) label = t('dockUnavailable')
      else if (key === 'unknown') label = snapshot === null ? t('detailsLoading') : t('dockUnavailable')
      else label = t(dockLabels[key] ?? 'dockStopped')
      const busy = error === null && (pending !== null || Boolean(snapshot?.operation))
      const accessibleLabel = `${t('panel')} · ${label}. ${t('dockAria')}`
      return h('div', { className: 'cua-sandbox-dock' },
        h('style', null, CSS),
        h('div', { className: 'cua-sandbox-dock__wrap' },
          h('button', {
            type: 'button',
            className: 'cua-sandbox-dock__button',
            title: accessibleLabel,
            'aria-label': accessibleLabel,
            onClick: () => { if (typeof props.openPanel === 'function') props.openPanel() },
          },
            h('span', { className: `cua-sandbox-tone--${description.tone}` }, h(SandboxGlyph, { size: 14 })),
            h('span', { className: 'cua-sandbox-dock__name' }, t('panel')),
            h('span', { className: 'cua-sandbox-dock__sep', 'aria-hidden': true }, '·'),
            h('span', { className: 'cua-sandbox-dock__state' }, busy ? h(Spinner) : null, label),
            h('span', { className: 'cua-sandbox-dock__cue' }, h(ArrowGlyph, { size: 12 })),
          ),
        ),
      )
    }

    /**
     * Sidebar glyph.
     * @param {{ size?: number }} props sidebar provided size.
     */
    function SidebarGlyph({ size }) {
      return h(SandboxGlyph, { size: typeof size === 'number' ? size : 16 })
    }

    /**
     * Register this plugin's dictionaries, management page, sidebar entry, and composer strip.
     * @param {any} ctx browser plugin context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'cua-sandbox: zh dictionary')
      ctx.effect(() => ctx.locale.register(NS, 'en', en), 'cua-sandbox: en dictionary')
      const t = ctx.locale.bind(NS)
      const statusStore = createStatusStore()
      const face = {
        openPanel: () => ctx.layout.selectPanel(PANEL_ID),
        statusStore,
      }
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => face,
      }, SandboxPage))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        label: () => t('panel'),
        locale: NS,
      }, SidebarGlyph))
      ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
        name: 'conversation.composer.dock',
        id: 'cua-sandbox-status',
        order: 12,
        locale: NS,
        inject: () => face,
      }, SandboxDock))
    }

    return { inject: ['slots', 'locale', 'layout'], apply }
  },
})
