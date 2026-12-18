# Windows Sandbox for CUA

Provides the agent with tools to run Computer Use in one **named Windows Sandbox**. The agent starts and manages the sandbox on demand; the user does not need to open this page or press Start first.

## Use it

- Ask the agent for a task in the Windows sandbox, for example: “In the Windows Sandbox, open On-Screen Keyboard and check that it accepts input.”
- The always-present `windows_sandbox` tool lets the agent call `start`. That call prepares the worker runtime if needed, boots the sandbox, and waits until the Computer Use MCP tools are actually connected before it returns. Repeating `start` reuses the running sandbox.
- The agent then uses `mcp__cua_sandbox__cua_get_api_reference`, `mcp__cua_sandbox__cua_run_code`, and `mcp__cua_sandbox__cua_reset` with the `cua_sandbox` MCP server. `windows_sandbox` also supports `status`, `stop`, `restart`, `clean`, and `reconnect`.
- The **Windows Sandbox** page and the small composer strip show progress and tool readiness. Manual Start/Stop/Restart/Clean controls are folded under **Admin actions** for troubleshooting only.
- After `start`, while this process owns a ready, running sandbox, `status` reports the current run's host and guest workspace paths. Put input files in the shared workspace on the host, use `cua_run_code`'s Node `fs`/`child_process` APIs to read them and run CLI work in the guest, then read result files from the host workspace. Workspace paths can be visible while the CUA tools are still connecting or failed; `cua_run_code` is callable only after those tools are connected.

## Identity and isolation

- The plugin keeps one UUID for this installation and passes it to `wsb start --id`. Windows Sandbox rejects a concurrent start of the same ID. Stopping and starting again keeps the same identity; the controller waits for Hyper-V to release a stopped ID before reusing it. Starting while it is already running reuses the running worker.
- A cross-process lock serializes lifecycle changes made by different DSH Hosts using the same state directory. Only one host process owns the running sandbox at a time, and the others show it as owned elsewhere.
- `wsb list` may contain other Windows Sandboxes. They appear as a separate count in the page and are never adopted or stopped.
- MCP tools are registered at runtime under the `cua_sandbox` server name and removed on stop or plugin unload. No profile overlay or second DSH launch is required.
- Worker tokens are generated per run and stay in the local state directory; they are not stored in the persisted state JSON.
- The guest can write to the entire run output directory, including its DSH home and logs; the workspace is the agreed handoff directory, not a smaller permission boundary. Put only files intended for guest access in shared directories.

## Limits

- Starting a sandbox requires Windows 11 24H2 or later with the Windows Sandbox optional feature enabled, hardware virtualization, and the Windows Sandbox CLI. The pinned worker runtime is about 0.8 GB and is prepared on the first start when missing.
- The first sandbox start and first guest MCP connection can take one to two minutes while the guest CUA worker starts. Progress is visible on the page and `windows_sandbox status` reports the MCP connection state.
- System mouse and keyboard input may require focusing the target application in the sandbox window because Windows may deny foreground activation. UI Automation, window-message input, and screenshots do not need that focus.
- Stopping the plugin or exiting DSH stops the sandbox owned by that process. Other sandboxes are left alone.
