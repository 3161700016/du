# DeepSeek Harness 插件清单与依赖关系图

> 生成时间：2026-09-30 14:13 (+08:00) · 数据来源：`D:\DeepSeekHarness\packages\**\src\**\*.ts`（忽略 lib/node_modules/tests）+ 各包 `package.json` + `bundle/*/cordis.patch.yml`
> 提取口径：`export class X extends Service` + `static inject`、`export const name/inject`、默认导出对象 `{ name, inject, apply }`、`ctx.inject([...])`、`ctx.provide('k')`、`super(ctx, 'key')`。
> 全仓库共 **227 个包**、**451 条插件记录**：其中 **227 条**是每个包固定的 companion 插件 `<pkg>-invariant`（`inject = ['invariants']`，见附录 A），**224 条**为实质插件记录（functional 82 / other 70 / service-class 72）。

## 第一节 · 总表（按包分组）

说明：`inject 依赖` 列区分声明形式（`static:` = Service 静态注入；`export const:` = 函数式插件导出；`inject:` = 对象字面量/插件选项；`ctx.inject():` = 运行期按名注入）。`—` 表示无静态依赖（可能有 `ctx.get('…')` 机会式依赖）。

### core（内核：agent / loop / session / tools / system-prompt / scope）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| agents（组合id: agent；服务键: agents） | `core\agent` | ctx.inject(): typert | Agent interface, registry, initiator scope, and event vocabulary for the DeepSeek Harness |
| agentDefaultModel（组合id: agent-default-model；服务键: agentDefaultModel） | `core\agent-default-model` | — | Default model selection shared by Agent entry points |
| agentLoop（组合id: agent-loop；服务键: agentLoop） | `core\agent-loop` | static: agents, sessions, llm, tools, systemPrompt; ctx.inject(): sessionPersistence | The concrete agent loop plugin for the DeepSeek Harness |
| sessions（组合id: session；服务键: sessions） | `core\session` | ctx.inject(): typert | Event-sourced session store for the DeepSeek Harness |
| systemPrompt（组合id: system-prompt；服务键: systemPrompt） | `core\system-prompt` | — | System prompt assembly registry for the DeepSeek Harness |
| tools（组合id: tools；服务键: tools） | `core\tools` | static: systemPrompt | Tool registry and execution pipeline for the DeepSeek Harness |

### context（上下文注入：instructions / file-reference / time / tmux）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| agent-instructions（组合id: agent-instructions） | `context\agent-instructions` | — | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| fileReferences（服务键: fileReferences） | `context\file-reference` | — | File-reference discovery contract and shared @file grammar |
| file-reference-local（组合id: file-reference-local） | `context\file-reference-local` | static: agents; ctx.inject(): systemPrompt, tools | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| sessionReferenceResolver（组合id: session-reference；服务键: sessionReferenceResolver） | `context\session-reference` | static: sessionQuery | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| time-context | `context\time-context` | export const: agents | Opt-in durable per-step context with the current time and elapsed time |
| tmux-context | `context\tmux-context` | export const: agents | Opt-in durable per-step context with this agent's tmux pane and window location |

### session（会话域：session-query / 标题 / 投影 / 持久化 / 遥测）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| session-checkpoint-policy（组合id: session-checkpoint-policy） | `session\session-checkpoint-policy` | export const: llm, sessionPersistence, sessions, tools | Semantic session durability checkpoints before model requests and tool side effects |
| sessionPersistence（服务键: sessionPersistence） | `session\session-persistence` | — | Abstract durable session persistence seam (ctx.sessionPersistence) for the DeepSeek Harness |
| session-persistence-jsonl（组合id: session-persistence-jsonl） | `session\session-persistence-jsonl` | static: sessions | JSONL durable session persistence backend for the DeepSeek Harness |
| session-persistence-sqlite（无 name/服务键导出，文件: index.ts） | `session\session-persistence-sqlite` | static: sessions | SQLite durable session persistence with physical chunk-row packing |
| sessionProjections（组合id: session-projection；服务键: sessionProjections） | `session\session-projection` | ctx.inject(): sessionProjections | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessionProjectio… |
| sessionProjectionCache（组合id: session-projection-cache；服务键: sessionProjectionCache） | `session\session-projection-cache` | static: storageDomain, sessionProjections, sessionPersistence, sessions | Persisted projection cache (ctx.sessionProjectionCache): durable per-session projection checkpoints over the domain data… |
| session-stats（组合id: session-stats） | `session\session-stats` | export const: sessionProjections | Whole-log conversation counts and wall times projection (sessionStats) for the DeepSeek Harness |
| sessionTelemetry（服务键: sessionTelemetry） | `session\session-telemetry` | — | SessionTelemetryBackend seam for the DeepSeek Harness: session-event capture, projection, redaction, and handoff to a re… |
| session-telemetry-otel（组合id: session-telemetry-otel） | `session\session-telemetry-otel` | static: sessions | OpenTelemetry backend for the DeepSeek Harness telemetry seam: hands captured session records to the OTel JS SDK's log p… |
| sessionTitle（组合id: session-title；服务键: sessionTitle） | `session\session-title` | static: sessions; ctx.inject(): sessionProjections | Log-backed session title service and provider registry for the DeepSeek Harness |
| session-title-all-prompts-llm | `session\session-title-all-prompts-llm` | export const: sessionTitle, llm, sessions | All-user-messages LLM provider plugin for DeepSeek Harness session titles |
| session-title-first-prompt-llm（组合id: session-title-llm） | `session\session-title-first-prompt-llm` | export const: sessionTitle, llm, sessions | First-message LLM provider plugin for DeepSeek Harness session titles |
| session-log-download（组合id: session-log-download；provide: sessionLogDownload） | `session-query\session-log-export` | export const: slots, locale | Web Session-log export command and shared download dialog |
| session-log-download（组合id: session-log-download） | `session-query\session-log-export` | export const: commands | Web Session-log export command and shared download dialog |
| session-query（无 name/服务键导出，文件: corpus.ts） | `session-query\session-query` | ctx.inject(): sessionPersistence | Combined session query service contract with concrete reads, traces, and filters |
| sessionQuery（服务键: sessionQuery） | `session-query\session-query` | static: sessions | Combined session query service contract with concrete reads, traces, and filters |
| session-query-sqlite（组合id: session-query-sqlite） | `session-query\session-query-sqlite` | ctx.inject(): sessionPersistence | Concrete ctx.sessionQuery backend with SQLite FTS5 search |

### llm（模型适配与重试 / token 计量）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| llm（组合id: llm；服务键: llm） | `llm\llm` | — | Provider-neutral LLM service interface for the DeepSeek Harness |
| llm-deepseek（组合id: llm-deepseek） | `llm\llm-deepseek` | export const: llm | DeepSeek chat-completions adapter for the DeepSeek Harness LLM seam |
| llm-pi-ai（组合id: llm-pi-ai） | `llm\llm-pi-ai` | export const: llm; ctx.inject(): authorization | pi-ai-backed DeepSeek adapter for the DeepSeek Harness LLM seam (design-verification twin of dsh-llm-deepseek) |
| llm-retry（组合id: llm-retry） | `llm\llm-retry` | export const: agents | Provider-routed LLM request retry policy for the DeepSeek Harness |
| tokenMeter（组合id: token-meter；服务键: tokenMeter） | `llm\token-meter` | ctx.inject(): sessionProjections | Replay-aware token measurement service (ctx.tokenMeter) for the DeepSeek Harness |

### compaction（上下文压缩）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| command-compact（组合id: command-compact） | `compaction\command-compact` | export const: commands, compaction | Human-facing slash command for explicit session compaction |
| compaction（服务键: compaction） | `compaction\compaction` | — | Abstract compaction service seam (ctx.compaction) for the DeepSeek Harness |
| compaction-basic（组合id: compaction-basic） | `compaction\compaction-basic` | static: llm, tokenMeter, sessions | Token-meter-driven compaction policy and LLM summarization backend for the DeepSeek Harness |
| toolResultPruner（组合id: tool-result-pruner；服务键: toolResultPruner） | `compaction\compaction-tool-result-pruner` | static: tokenMeter | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |

### tool-*（工具插件族）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| tool-presentation | `core\agent-tool-presentation` | export const: tools; ctx.inject(): codeRuntime | Agent-plane presentation selector: composes one agent's tools as Code Mode, native, or both |
| tool-agent-team | `experimental\tool-agent-team` | export const: agents, agentTeams, tools, systemPrompt | Scoped model-facing Agent Teams tools over ctx.agentTeams |
| tool-cordis | `extensions\tool-cordis` | export const: tools, systemPrompt, dynamicCordisRunner, cordisInspect | Self-referential cordis toolset: inspect the live runtime, mount and dispose model-written plugins |
| tool-fs（组合id: tool-fs） | `fs\tool-fs` | export const: tools, fs, systemPrompt; ctx.inject(): attachments | Model-facing filesystem tools (read, write, edit) over the DeepSeek Harness filesystem seam (ctx.fs) |
| tool-fs-search（组合id: tool-fs-search） | `fs\tool-fs-search` | export const: tools, systemPrompt, subprocess | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| tool-str-replace-editor（组合id: tool-str-replace-editor） | `fs\tool-str-replace-editor` | export const: tools, fs | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |
| tool-goal（组合id: tool-goal） | `goal\tool-goal` | export const: agents, goals, tools, systemPrompt | Model-facing same-session goal tools with execution-time authority checks |
| tool-ask-user | `interaction\tool-ask-user` | export const: tools, userQuestions | Model-facing ask_user_question tool over the ctx.userQuestions seam |
| tool-jobs（组合id: tool-jobs） | `jobs\tool-jobs` | export const: tools, jobs, systemPrompt | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |
| tool-lsp | `lsp\tool-lsp` | export const: tools, lsp, systemPrompt | Model-facing lsp tool over the DeepSeek Harness LSP capability seam (ctx.lsp) — one read-only tool with goToDefinition/f… |
| tool-session-query | `session-query\tool-session-query` | export const: tools, systemPrompt, sessionQuery | Workspace-authorized model-facing session history search, trace, and event read tools |
| tool-bash（组合id: tool-bash） | `shell\tool-bash` | export const: tools, shell, systemPrompt, shellEnv | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| tool-bash-persistent | `shell\tool-bash-persistent` | export const: tools, terminals | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| tool-pwsh（组合id: tool-pwsh） | `shell\tool-pwsh` | export const: tools, shell, systemPrompt, shellEnv | Model-facing pwsh tool over the bash executor seam |
| tool-pwsh-persistent | `shell\tool-pwsh-persistent` | export const: tools, terminals | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |
| tool-skill（组合id: tool-skill） | `skill\tool-skill` | export const: agents, tools, skills | Model-facing skill loading tool for the DeepSeek Harness |
| tool-subagent（组合id: tool-subagent/tool-subagent-fork） | `subagent\tool-subagent` | export const: tools, subagents, systemPrompt | Model-facing subagent delegation tool over the ctx.subagents seam |
| tool-subagent-control（组合id: tool-subagent-control/tool-subagent-list-agents） | `subagent\tool-subagent-control` | export const: tools, subagents | Globally named send_message, interrupt_agent, and list_agents tools over ctx.subagents continuations |
| tool-subagent-list-agents（组合id: tool-subagent-control/tool-subagent-list-agents） | `subagent\tool-subagent-control` | export const: tools, subagents, agents | Globally named send_message, interrupt_agent, and list_agents tools over ctx.subagents continuations |
| tool-subagent-report（组合id: tool-subagent-report） | `subagent\tool-subagent-report` | export const: subagents, tools, systemPrompt | Child-scoped report tool over ctx.subagents continuations |
| tool-terminal | `terminal\tool-terminal` | export const: terminals, tools, systemPrompt | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |
| tool-todo（组合id: tool-todo） | `todo\tool-todo` | export const: tools; ctx.inject(): sessionProjections | Model-facing todo_write tool over the DeepSeek Harness event-sourced session log |
| tool-web（组合id: tool-web） | `web\tool-web` | export const: tools, web, systemPrompt | Model-facing web tools (web_search, web_fetch) over the DeepSeek Harness web capability seam (ctx.web) |
| tool-ralph（组合id: tool-ralph） | `workflow\tool-ralph` | export const: tools, workflowEngine, subagents, systemPrompt | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| tool-workflow（组合id: tool-workflow） | `workflow\tool-workflow` | export const: tools, workflowEngine, systemPrompt | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |

### sandbox / fs / e2b（文件系统与沙箱边界）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| e2b（服务键: e2b） | `e2b\e2b` | — | Shared E2B sandbox lifecycle for DeepSeek Harness provider adapters |
| fs-e2b（无 name/服务键导出，文件: index.ts） | `e2b\fs-e2b` | static: e2b | E2B filesystem implementation for DeepSeek Harness |
| subprocess-e2b（无 name/服务键导出，文件: index.ts） | `e2b\subprocess-e2b` | static: e2b | E2B subprocess implementation for DeepSeek Harness |
| fs（服务键: fs） | `fs\fs` | — | Abstract filesystem capability seam (ctx.fs) for the DeepSeek Harness — vocabulary types, the FileSystem service (text I… |
| fs-observation-policy（组合id: fs-observation-policy） | `fs\fs-observation-policy` | — | File-context policy plugin for the DeepSeek Harness — observed-state, read-before-edit, and version-guarded write/edit a… |
| fs-sandbox（组合id: fs-sandbox） | `fs\fs-sandbox` | static: sandboxPolicy | Sandbox-enforcing implementation of the DeepSeek Harness filesystem seam: fences write/edit by the per-call sandbox mode… |
| tool-fs（组合id: tool-fs） | `fs\tool-fs` | ctx.inject(): attachments | Model-facing filesystem tools (read, write, edit) over the DeepSeek Harness filesystem seam (ctx.fs) |
| sandbox（服务键: sandbox） | `sandbox\sandbox` | — | Abstract process-sandbox seam (ctx.sandbox) for the DeepSeek Harness: same-world confinement vocabulary and the SandboxP… |
| sandboxPolicy（组合id: sandbox-policy；服务键: sandboxPolicy） | `sandbox\sandbox-policy` | ctx.inject(): systemPrompt | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and workspace … |

### subagent（子代理驱动与工具）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| subagents（组合id: subagent；服务键: subagents） | `subagent\subagent` | ctx.inject(): agents, sessionProjections | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| subagent-acp | `subagent\subagent-acp` | export const: subagents, subprocess | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol |
| subagent-claude-code（组合id: subagent-claude-code） | `subagent\subagent-claude-code` | export const: subagents, subprocess | One-shot Claude Code subagent provider over the official Agent SDK |
| subagent-codex（组合id: subagent-codex） | `subagent\subagent-codex` | export const: subagents, subprocess | One-shot Codex subagent provider over the official app-server protocol |
| subagent-dsh-sdk | `subagent\subagent-dsh-sdk` | export const: subagents | Out-of-process SDK subagent backend: drives a child DeepSeek Harness runtime subprocess over stdio JSON-RPC through the … |
| subagent-fork-in-process（组合id: subagent-fork-in-process） | `subagent\subagent-fork-in-process` | export const: subagents | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| subagent-spawn-in-process（组合id: subagent-spawn-in-process） | `subagent\subagent-spawn-in-process` | export const: subagents | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |

### workflow（工作流执行与工具）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| workflowEngine（服务键: workflowEngine） | `workflow\workflow` | — | Workflow capability seam: ctx.workflowEngine service, run vocabulary, and workflow/* events |
| workflow-worker-thread（组合id: workflow-worker-thread） | `workflow\workflow-worker-thread` | static: subagents | worker-thread workflow engine: executes model-written orchestration scripts off the host event loop, bridging agent() ca… |

### goal（同会话目标）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| command-goal（组合id: command-goal） | `goal\command-goal` | export const: commands, goals | Human-facing slash command for persisted same-session goals |
| goals（组合id: goal；服务键: goals） | `goal\goal` | static: agents; ctx.inject(): sessionProjections | Event-sourced same-session goal state and lifecycle service for the DeepSeek Harness |
| goal-round-driver（组合id: goal-round-driver） | `goal\goal-round-driver` | export const: agents, goals, sessions | Race-fenced same-session goal-round driver |

### skill（技能系统）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| skills（组合id: skill；服务键: skills） | `skill\skill` | — | Agent skill provider registry for the DeepSeek Harness |
| skill-badge（组合id: skill-badge） | `skill\skill-badge` | export const: skills | Bundled dsh badge skill provider for DeepSeek Harness |
| skill-filesystem（组合id: skill-filesystem） | `skill\skill-filesystem` | export const: skills | Local filesystem skill provider for the DeepSeek Harness |

### storage（键值/域存储）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| storage（组合id: storage；服务键: storage） | `storage\storage` | — | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the DeepSeek Harness |
| storage-domain（组合id: storage-domain；provide: storageDomain） | `storage\storage-domain` | export const: storage | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for the DeepSee… |
| storage-json（组合id: storage-json） | `storage\storage-json` | export const: storage | JSON file KV storage backend for the DeepSeek Harness storage hub |
| storage-sqlite | `storage\storage-sqlite` | export const: storage | SQLite storage backend (kv facet) for the DeepSeek Harness storage hub |

### web（搜索/抓取提供方与工具）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| web（组合id: web；服务键: web） | `web\web` | — | Abstract web access capability seam (ctx.web) for the DeepSeek Harness — search/fetch provider registry, registration-or… |
| web-fetch-http | `web\web-fetch-http` | export const: web | Anonymous public HTTP(S) fetch provider for the DeepSeek Harness web capability seam (ctx.web) |
| web-search-deepseek（组合id: web-search-deepseek） | `web\web-search-deepseek` | export const: web | DeepSeek-backed search provider (native web_search via the Anthropic-compatible API) for the DeepSeek Harness web capabi… |
| web-search-exa | `web\web-search-exa` | export const: web | Exa-backed search provider for the DeepSeek Harness web capability seam (ctx.web) |
| web-search-perplexity | `web\web-search-perplexity` | export const: web | Perplexity-backed search provider for the DeepSeek Harness web capability seam (ctx.web) |

### client-ui-*（Web 客户端 UI 插件）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| connection（组合id: connection；provide: connection） | `client\connection` | — | Wire consumer layer: HTTP-up/WebSocket-down client, ConnectionController dual streams with reconnect, and fixture api |
| client-connection（组合id: connection） | `client\connection` | export const: webServer; ctx.inject(): apiProxy | Wire consumer layer: HTTP-up/WebSocket-down client, ConnectionController dual streams with reconnect, and fixture api |
| connection（组合id: connection；服务键: connection） | `client\connection` | — | Wire consumer layer: HTTP-up/WebSocket-down client, ConnectionController dual streams with reconnect, and fixture api |
| client-hmr（组合id: client-hmr） | `client\hmr` | export const: loader, modules | Dev-only hot-reload driver for script-loaded client entries: SSE rebuilt frames → invalidate/prefetch → fiber swap throu… |
| client-hmr（组合id: client-hmr） | `client\hmr` | export const: clientModules, webServer | Dev-only hot-reload driver for script-loaded client entries: SSE rebuilt frames → invalidate/prefetch → fiber swap throu… |
| locale（组合id: locale；provide: locale） | `client\locale` | export const: slots, connection, remote, settingsScope | Locale plugin: Host-backed zh/en preference, browser-derived fallback, locale snapshots, and typed namespace dictionarie… |
| locale（组合id: locale） | `client\locale` | ctx.inject(): settings | Locale plugin: Host-backed zh/en preference, browser-derived fallback, locale snapshots, and typed namespace dictionarie… |
| modules（组合id: modules；provide: modules） | `client\modules` | — | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, bundle ro… |
| clientModules（组合id: modules；服务键: clientModules） | `client\modules` | static: webServer, loader | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, bundle ro… |
| conversationEvents（组合id: client-runtime；服务键: conversationEvents） | `client\runtime` | — | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| conversationViews（组合id: client-runtime；服务键: conversationViews） | `client\runtime` | — | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| client-runtime（组合id: client-runtime） | `client\runtime` | export const: connection, typert, remote, remote.commands | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| client-runtime（组合id: client-runtime；provide: sessions） | `client\runtime` | — | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| slots（组合id: client-runtime；服务键: slots） | `client\runtime` | — | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| client-runtime（组合id: client-runtime；provide: workspaces） | `client\runtime` | — | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| ui-agent-preset（组合id: ui-agent-preset） | `client\ui-agent-preset` | export const: slots, locale, connection, remote, settingsScope; ctx.inject(): slots, conversation, sessions, workspaces | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| ui-attachment（组合id: ui-attachment） | `client\ui-attachment` | export const: slots | Dynamic attachment presentation plugin for conversation input and message-image slots |
| ui-brand-official（组合id: ui-brand-official） | `client\ui-brand-official` | export const: slots | Official DeepSeek Harness brand occupants for the Web client's sidebar and conversation Hero slots |
| ui-commands（组合id: ui-commands） | `client\ui-commands` | export const: inputTriggers, sessions, remote, remote.commands, locale; ctx.inject(): slots, commandUi, sessions | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| commandUi（组合id: ui-commands；服务键: commandUi） | `client\ui-commands` | static: inputTriggers, sessions, remote, remote.commands | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| ui-conversation（组合id: ui-conversation） | `client\ui-conversation` | export const: slots, layout, sessions, workspaces, locale, connection, remote, settingsScope, conversationEvents, conversationViews | Conversation domain: skeleton, ordered chat flow, composer with the Host-backed busy-Enter preference, and details host |
| conversation（组合id: ui-conversation；服务键: conversation） | `client\ui-conversation` | — | Conversation domain: skeleton, ordered chat flow, composer with the Host-backed busy-Enter preference, and details host |
| ui-conversation（组合id: ui-conversation） | `client\ui-conversation` | ctx.inject(): settings | Conversation domain: skeleton, ordered chat flow, composer with the Host-backed busy-Enter preference, and details host |
| ui-deliverables（组合id: ui-deliverables；provide: chatFileMentions） | `client\ui-deliverables` | export const: slots, locale, conversationEvents, connection | Produced-files turn tail and clickable final-response file references for Web |
| ui-deliverables（组合id: ui-deliverables） | `client\ui-deliverables` | export const: systemPrompt | Produced-files turn tail and clickable final-response file references for Web |
| ui-directory-picker-browse（无 name/服务键导出，文件: index.ts） | `client\ui-directory-picker-browse` | export const: slots, workspaces, locale | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creation primitiv… |
| ui-directory-picker-native（无 name/服务键导出，文件: index.ts） | `client\ui-directory-picker-native` | export const: slots, workspaces | Native directory-picker surface: the renderless workspace directory-flow occupant driving the host's OS chooser |
| ui-goal（组合id: ui-goal） | `client\ui-goal` | export const: slots, sessions, remote, remote.goals, locale, conversationEvents | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| ui-input-trigger（组合id: ui-input-trigger） | `client\ui-input-trigger` | export const: sessions, locale; ctx.inject(): slots, inputTriggers, sessions | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| inputTriggers（组合id: ui-input-trigger；服务键: inputTriggers） | `client\ui-input-trigger` | static: sessions | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| ui-jobs（组合id: ui-jobs） | `client\ui-jobs` | export const: sessions, slots, locale | Session-header background-job list: live registry state mirrored from session/jobs frames |
| ui-layout（组合id: ui-layout；provide: layout） | `client\ui-layout` | export const: slots, theme | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| ui-message-feedback（组合id: ui-message-feedback） | `client\ui-message-feedback` | export const: slots, remote, remote.messageFeedback, locale | Per-message feedback controls contributed to the assistant-message action strip, backed by the messageFeedback Host Remo… |
| ui-model-selection（组合id: ui-model-selection） | `client\ui-model-selection` | export const: commandUi, connection, locale, sessions, slots, remote; ctx.inject(): commandUi, modelDirectories, slots | Model selection: the /model popupSelect over session.models / session.selectModel |
| modelDirectories（组合id: ui-model-selection；服务键: modelDirectories） | `client\ui-model-selection` | static: connection, sessions, remote | Model selection: the /model popupSelect over session.models / session.selectModel |
| ui-permission（组合id: ui-permission） | `client\ui-permission-presets` | export const: commandUi, sessions, slots, locale, connection, remote, settingsScope, settingsSchema | Permission surfaces: a new-session default in General settings and a current-session /permission popup over the permissi… |
| ui-plan（组合id: ui-plan） | `client\ui-plan` | export const: slots, remote, remote.commands, locale | Plan-mode composer control: the conversation.input.plan seat over the plan projection and the /plan command channel |
| ui-reference（组合id: ui-reference） | `client\ui-reference` | export const: inputTriggers, locale, remote, remote.fileReferences, remote.sessionReferenceResolver | Unified Web @file and @session reference source |
| ui-renderer（组合id: ui-renderer；provide: uiRenderer） | `client\ui-renderer` | export const: slots, sessions | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| ui-settings（组合id: ui-settings） | `client\ui-settings` | export const: connection, remote | Settings domain base plugin: the settings-namespace scope service and the canonical settings slot-type contract |
| settingsSchema（组合id: ui-settings；服务键: settingsSchema） | `client\ui-settings` | — | Settings domain base plugin: the settings-namespace scope service and the canonical settings slot-type contract |
| settingsScope（组合id: ui-settings；服务键: settingsScope） | `client\ui-settings` | — | Settings domain base plugin: the settings-namespace scope service and the canonical settings slot-type contract |
| ui-settings-general（组合id: ui-settings-general） | `client\ui-settings-general` | export const: slots, locale, connection, settingsScope | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, setting… |
| ui-settings-general（组合id: ui-settings-general） | `client\ui-settings-general` | ctx.inject(): settings | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, setting… |
| ui-settings-models（组合id: ui-settings-models） | `client\ui-settings-models` | export const: slots, locale, connection, remote, settingsScope, settingsSchema | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| ui-settings-plugin-inventory（组合id: ui-settings-plugin-inventory） | `client\ui-settings-plugin-inventory` | export const: slots, locale, remote, remote.pluginInventory | Read-only Cordis Loader inventory tab in Web Plugins settings |
| ui-settings-plugins（组合id: ui-settings-plugins） | `client\ui-settings-plugins` | export const: slots, locale, connection, remote, settingsScope | Plugins settings section with feature-owned tabs and configurable host-plane plugin cards |
| ui-sidebar（组合id: ui-sidebar） | `client\ui-sidebar` | export const: slots, layout, sessions, workspaces, locale | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| ui-skill（组合id: ui-skill） | `client\ui-skill` | export const: inputTriggers, connection, sessions, slots, locale, remote | Web skill references and the dedicated skill tool row |
| ui-subagent（组合id: ui-subagent） | `client\ui-subagent` | export const: sessions, slots, locale | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| ui-theme（组合id: ui-theme；provide: theme） | `client\ui-theme` | export const: slots, locale, connection, remote, settingsScope | Theme plugin: Host bootstrap for the pre-plugin palette; DOM-free ThemeRuntime for light/dark/system state; --dsw-* toke… |
| ui-theme（组合id: ui-theme） | `client\ui-theme` | ctx.inject(): settings | Theme plugin: Host bootstrap for the pre-plugin palette; DOM-free ThemeRuntime for light/dark/system state; --dsw-* toke… |
| ui-tool（组合id: ui-tool） | `client\ui-tool` | export const: slots, connection | Client Tool call-tree renderer and keyed per-tool presentation slot |
| ui-trajectory（组合id: ui-trajectory） | `client\ui-trajectory` | export const: slots, conversationEvents, conversationViews, sessions, locale | Trajectory event ledger with an interactive timing overview: pure-consumer plugin registering into the conversation View… |
| ui-user-questions（组合id: ui-user-questions） | `client\ui-user-questions` | export const: slots, locale | Web ask_user_question feature: host tool mount plus composer-takeover question UI |
| ui-workflow-run（组合id: ui-workflow-run） | `client\ui-workflow-run` | export const: conversationEvents, slots, sessions, locale | Durable workflow-run Conversation Node and nested member disclosure for dsh web |
| ui-workspace（组合id: ui-workspace） | `client\ui-workspace` | export const: slots, sessions, workspaces, locale, connection | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |
| web（无 name/服务键导出，文件: boot.ts） | `client\web` | ctx.inject(): uiRenderer | Web boot kernel: static module table, Cordis loader, framework-free boot page, and UI-renderer handoff |

### 其他（boot / bundle / host / shell / interaction / credentials / acp / mcp / guard / jobs / extensions / preset / util / workspace / experimental / examples …）

| 插件名 | 包 | inject 依赖 | 一句话功能 |
|---|---|---|---|
| acp | `acp\acp` | export const: agents | Automation-only Agent Client Protocol server for driving DeepSeek Harness agents over JSON-RPC stdio |
| remote（组合id: typert-gateway；服务键: remote） | `api\gateway` | export const: typert, connection | Typert Remote Host dispatcher and Client API endpoint |
| typertGateway（组合id: typert-gateway；服务键: typertGateway） | `api\gateway` | static: typert; ctx.inject(): connection | Typert Remote Host dispatcher and Client API endpoint |
| api-remotes（组合id: api-remotes） | `api\remotes` | ctx.inject(): typert | Remote BFF assembly and Host Agent/Session lookup policy |
| api-remotes（组合id: api-remotes） | `api\remotes` | export const: remote | Remote BFF assembly and Host Agent/Session lookup policy |
| attachments（服务键: attachments） | `attachment\attachment` | — | Durable immutable attachment storage seam for the DeepSeek Harness |
| app-boot（无 name/服务键导出，文件: index.ts）（provide: dshHomePath） | `boot\app-boot` | — | Shared boot glue for the app bins: .env loading, fail-loud Loader guards, snapshot-aware config resolution, and the Load… |
| cmdline（无 name/服务键导出，文件: index.ts）（provide: cmdlineArgs/appExit） | `boot\cmdline` | — | Immutable command-line handoff from a dsh launcher to any app plugin that injects cmdlineArgs |
| headless-runner（组合id: headless-startup/headless-runner） | `bundle\headless` | export const: agentDefaultModel, agents, sessions | The dsh one-shot bundle: a direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer |
| headless-startup（组合id: headless-startup/headless-runner） | `bundle\headless` | export const: cmdlineArgs | The dsh one-shot bundle: a direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer |
| web-app（组合id: web-startup/web-runtime） | `bundle\web-app` | export const: webServer; ctx.inject(): systemPrompt, shellEnv | The dsh browser-surface bundle: the web patch layer over dsh-base plus the runtime glue plugin (frontend dist serving, w… |
| web-startup（组合id: web-startup/web-runtime） | `bundle\web-app` | export const: cmdlineArgs | The dsh browser-surface bundle: the web patch layer over dsh-base plus the runtime glue plugin (frontend dist serving, w… |
| codeRuntime（服务键: codeRuntime） | `code-runtime\code-runtime` | — | Abstract code-execution seam (ctx.codeRuntime) for the DeepSeek Harness |
| authorization（服务键: authorization） | `credentials\authorization` | static: credentials | Authorization seam (ctx.authorization): plugin-owned flows that obtain a credential through a conversation with the huma… |
| credentials（服务键: credentials） | `credentials\credentials` | — | Abstract credential seam (ctx.credentials): settings carry references to secrets, providers own the values |
| acp-demo | `examples\acp-demo` | — | ACP automation server app: agent spine + JSONL persistence + ACP transport, with a JSON-RPC stdio bin |
| agent-spine-demo | `examples\agent-spine-demo` | — | The default executor-less/UI-less agent spine with fallback session titles, provider-routed retry, and optional persiste… |
| agentTeams（服务键: agentTeams） | `experimental\agent-team` | static: agents, sessions, sessionPersistence, subagents | Implicit-root Agent Teams roster, durable peer mailbox, and shared task DAG |
| cordis-client-runner（组合id: cordis-client-runner；provide: dynamicCordisRunner） | `extensions\cordis-client-runner` | export const: loader, modules, slots, remote, remote.dynamicCordisRunner | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entr… |
| cordis-client-runner（组合id: cordis-client-runner；provide: cordisInspect） | `extensions\cordis-client-runner` | — | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entr… |
| timer（组合id: cordis-client-runner；服务键: timer） | `extensions\cordis-client-runner` | — | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entr… |
| cordis-host-runner（组合id: cordis-host-runner） | `extensions\cordis-host-runner` | inject: bash, tools | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half p… |
| dynamicCordisRunner（组合id: cordis-host-runner；服务键: dynamicCordisRunner） | `extensions\cordis-host-runner` | static: tools | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half p… |
| cordisInspect（组合id: cordis-host-runner；服务键: cordisInspect） | `extensions\cordis-host-runner` | — | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half p… |
| ApprovalService, LlmRuntime, SubagentRuntime, SystemPrompt, ToolRuntime（类: ApprovalService/LlmRuntime/SubagentRuntime/SystemPrompt/ToolRuntime） | `extensions\tool-cordis` | — | Self-referential cordis toolset: inspect the live runtime, mount and dispose model-written plugins |
| tool-cordis（无 name/服务键导出，文件: prompt.ts） | `extensions\tool-cordis` | inject: serviceName, requiredService | Self-referential cordis toolset: inspect the live runtime, mount and dispose model-written plugins |
| ui-cordis（组合id: ui-cordis） | `extensions\ui-cordis` | export const: slots, locale, inputTriggers, remote, remote.dynamicCordisRunner, dynamicCordisRunner | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |
| command-feedback（组合id: command-feedback） | `feedback\command-feedback` | export const: commands | Log-only session feedback producer and human-facing slash command |
| messageFeedback（组合id: message-feedback；服务键: messageFeedback） | `feedback\message-feedback` | static: storageDomain, sessionPersistence, sessions | Lifecycle-bound per-message rating and note sidecar for the DeepSeek Harness |
| repeat-tool-reminder（组合id: repeat-tool-reminder） | `guard\repeat-tool-reminder` | — | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| timeout-policy（组合id: timeout-policy） | `guard\timeout-policy` | export const: tools | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOOL_TIMEOUT … |
| hooks-claude-code | `hooks\hooks-claude-code` | export const: shell | Bridge plugin: run a Claude Code hooks.json / settings hook config on the DeepSeek Harness interception seams |
| hooks-codex | `hooks\hooks-codex` | export const: shell | Bridge plugin: run a Codex hooks.json hook config on the DeepSeek Harness interception seams |
| api-gateway（组合id: api-gateway） | `host\apiproxy` | ctx.inject(): sessionProjections, attachments | API gateway: the ApiProxy contract (api/), the fetch carrier pair (fetch/), and the host-side gateway plugin providing c… |
| apiProxy（组合id: api-gateway；服务键: apiProxy） | `host\apiproxy` | static: agentDefaultModel, agents, attachments, directoryPicker, llm, sessions, subagents, sessionQuery, tools, userQuestions, workspaceRegistry | API gateway: the ApiProxy contract (api/), the fetch carrier pair (fetch/), and the host-side gateway plugin providing c… |
| directoryPicker（服务键: directoryPicker） | `host\directory-picker` | — | Abstract workspace-directory picking seam (ctx.directoryPicker) for the DeepSeek Harness web GUI host |
| directory-picker-auto（组合id: directory-picker） | `host\directory-picker-auto` | export const: webServer, loader | Adaptive chooser of the directory-picker seam: resolves the host situation at boot and mounts the native or browse backe… |
| frontend-static | `host\frontend-static` | export const: webServer | SPA dist server for the Web shell: owns the webserver fallback seat, serving explicit index entries and static assets wi… |
| pluginInventory（组合id: plugin-inventory；服务键: pluginInventory） | `host\plugin-inventory` | static: loader | Read-only Remote projection of current Cordis Loader plugin state |
| webServer（组合id: webserver；服务键: webServer） | `host\webserver` | — | Web route-registration plugin: HTTP and upgrade routes, index transform taps, and static dist fallback; knows no harness… |
| commands（组合id: commands；服务键: commands） | `interaction\commands` | — | Plugin-owned human command registry for DeepSeek Harness UIs |
| permissionPresets（组合id: permission；服务键: permissionPresets） | `interaction\permission-presets` | static: shell, approval, sessions; ctx.inject(): sessionProjections, commands | User-facing permission presets (ctx.permissionPresets) for the DeepSeek Harness: one product-level Permissions select bu… |
| approval（组合id: approval；服务键: approval） | `interaction\user-approval` | ctx.inject(): systemPrompt | User-approval seam (ctx.approval) for the DeepSeek Harness: one-shot permission decisions dispatched to composed answere… |
| userQuestions（组合id: user-questions；服务键: userQuestions） | `interaction\user-questions` | — | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |
| jobs（服务键: jobs） | `jobs\jobs` | — | Background job registry (ctx.jobs) for the DeepSeek Harness — shared ids, owner isolation, polling, cancellation, and co… |
| lsp（服务键: lsp） | `lsp\lsp` | — | Abstract LSP capability seam (ctx.lsp) for the DeepSeek Harness — language-server provider registry keyed by branded id … |
| lsp-stdio | `lsp\lsp-stdio` | export const: fs, lsp, subprocess | Generic stdio language-server provider for the DeepSeek Harness LSP capability seam (ctx.lsp) — spawns configured server… |
| mcp-client | `mcp\mcp-client` | export const: tools | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |
| planMode（组合id: plan-mode；服务键: planMode） | `plan\plan-mode` | static: tools, systemPrompt; ctx.inject(): sessionProjections, commands | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |
| agentPresets（组合id: agent-presets；服务键: agentPresets） | `preset\agent-presets` | static: loader; ctx.inject(): settings | Per-session agent composition from preset cordis.yml files for the DeepSeek Harness |
| persona | `preset\persona` | export const: systemPrompt | Composition-authored deployment persona section for the DeepSeek Harness |
| invariants（服务键: invariants） | `runtime-diagnostics\invariants` | — | Registry service for package-owned DeepSeek Harness runtime invariants |
| schedule | `schedule\schedule` | export const: agents, sessions, tools, sessionPersistence | Agent-scoped durable after, at, and fixed-rate reminders over the session event log |
| sdk-jsonrpc-server | `sdk\server` | export const: agents | Stdio JSON-RPC server plugin for out-of-process DeepSeek Harness SDK clients |
| settings（服务键: settings） | `settings\settings` | ctx.inject(): settings | Abstract user-settings seam (ctx.settings) for the DeepSeek Harness |
| bash-local（无 name/服务键导出，文件: index.ts） | `shell\bash-local` | static: subprocess | Local-subprocess implementation of the DeepSeek Harness bash executor seam |
| pwsh-local（无 name/服务键导出，文件: index.ts） | `shell\pwsh-local` | static: subprocess | Local PowerShell implementation of the DeepSeek Harness bash executor seam |
| shell（服务键: shell） | `shell\shell` | — | Abstract bash executor seam (ctx.shell) for the DeepSeek Harness |
| shell-env（组合id: shell-env；服务键: shellEnv） | `shell\shell-env` | — | Tool-independent managed DSH_* shell environment registry |
| spillStore（服务键: spillStore） | `spill\spill` | — | Abstract spill storage seam (ctx.spillStore) for the DeepSeek Harness — save oversized tool text and return a retrieval … |
| spill-policy（组合id: spill-policy） | `spill\spill-policy` | export const: tools | Tool-result spill policy for the DeepSeek Harness — replaces oversized plain-text tool results with a retained preview p… |
| subprocess（服务键: subprocess） | `subprocess\subprocess` | — | Subprocess seam (ctx.subprocess) for the DeepSeek Harness — managed process groups, bounded spill-backed output, and esc… |
| terminals（服务键: terminals） | `terminal\terminal` | — | Persistent PTY session seam for the DeepSeek Harness — owner-scoped ids, backend registry, interactive sends, reads, sig… |
| terminal-bash | `terminal\terminal-bash` | export const: terminals, sandboxPolicy, subprocess | Persistent shell PTY backend over the DeepSeek Harness subprocess terminal primitive |
| client-runtime（无 name/服务键导出，文件: index.ts）（provide: sessions/workspaces） | `test-support\client-runtime` | — | jsdom slot test runtime: real Cordis Context + SlotRegistry + UI renderer with test-owned session/workspace doubles for … |
| client-runtime（无 name/服务键导出，文件: remote.ts）（provide: remote） | `test-support\client-runtime` | — | jsdom slot test runtime: real Cordis Context + SlotRegistry + UI renderer with test-owned session/workspace doubles for … |
| llm-replay | `test-support\llm-replay` | export const: llm | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (keyless snap… |
| typert-loader（组合id: typert-loader） | `typert\loader` | export const: typert, loader | Loader integration for generated Typert package contributions |
| typert（组合id: typert；服务键: typert） | `typert\registry` | — | Runtime registry for generated package reflection and Zod schemas |
| workspaceRegistry（组合id: workspace；服务键: workspaceRegistry） | `workspace\workspace` | static: storageDomain, sessionPersistence | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment over the … |

## 第二节 · 被依赖最多的插件 TOP 20（骨架节点）

统计口径：全仓库所有实质插件记录（不含 227 个 `-invariant` companion）中，该服务键/插件名被 `static inject` / `export const inject` / `inject:` / `ctx.inject()` 引用的次数。`invariants` 是 companion 专用（227 次，见附录 A），不参与排名。

| 排名 | 服务键 / 插件名 | 被 inject 次数 | 提供方包 | 提供形式 | 典型注入方 |
|---|---|---|---|---|---|
| 1 | `tools` | 36 | `core\tools` | Service/provide | context\file-reference-local, agentLoop, tool-presentation, tool-agent-team |
| 2 | `sessions` | 36 | `client\runtime / core\session` | Service/provide | headless-runner, client\ui-agent-preset, client\ui-commands, commandUi |
| 3 | `slots` | 34 | `client\runtime` | Service/provide | client\locale, client\ui-agent-preset, client\ui-attachment, client\ui-brand-official |
| 4 | `locale` | 27 | `client\locale` | Service/provide | client\ui-agent-preset, client\ui-commands, client\ui-conversation, client\ui-deliverables |
| 5 | `systemPrompt` | 25 | `core\system-prompt` | Service/provide | web-app, client\ui-deliverables, context\file-reference-local, agentLoop |
| 6 | `remote` | 22 | `api\gateway` | Service/provide | api\remotes, client\locale, client\runtime, client\ui-agent-preset |
| 7 | `connection` | 18 | `client\connection` | Service/provide | typertGateway, remote, client\locale, client\runtime |
| 8 | `agents` | 18 | `core\agent` | Service/provide | acp, headless-runner, context\file-reference-local, time-context |
| 9 | `subagents` | 14 | `subagent\subagent` | Service/provide | agentTeams, apiProxy, subagent-acp, subagent-claude-code |
| 10 | `sessionProjections` | 11 | `session\session-projection` | Service/provide | goals, host\apiproxy, permissionPresets, tokenMeter |
| 11 | `llm` | 9 | `llm\llm` | Service/provide | compaction\compaction-basic, agentLoop, apiProxy, llm-deepseek |
| 12 | `sessionPersistence` | 9 | `session\session-persistence` | Service/provide | agentLoop, agentTeams, messageFeedback, schedule |
| 13 | `subprocess` | 8 | `subprocess\subprocess` | Service/provide | tool-fs-search, lsp-stdio, shell\bash-local, shell\pwsh-local |
| 14 | `settingsScope` | 8 | `client\ui-settings` | Service/provide | client\locale, client\ui-agent-preset, client\ui-conversation, client\ui-permission-presets |
| 15 | `typert` | 7 | `typert\registry` | Service/provide | typertGateway, remote, api\remotes, client\runtime |
| 16 | `loader` | 7 | `（仓库内无提供方，框架/远端提供）` | — | client-hmr, clientModules, cordis-client-runner, directory-picker-auto |
| 17 | `commands` | 6 | `interaction\commands` | Service/provide | command-compact, command-feedback, command-goal, permissionPresets |
| 18 | `workspaces` | 6 | `client\runtime` | Service/provide | client\ui-agent-preset, client\ui-conversation, client\ui-directory-picker-browse, client\ui-directory-picker-native |
| 19 | `settings` | 6 | `settings\settings` | Service/provide | client\locale, client\ui-conversation, client\ui-settings-general, client\ui-theme |
| 20 | `inputTriggers` | 6 | `client\ui-input-trigger` | Service/provide | client\ui-commands, commandUi, client\ui-input-trigger, client\ui-reference |

**骨架解读**：`sessions` / `tools` / `slots` / `locale` / `systemPrompt` 是五个“万人迷”节点——`sessions`（事件溯源会话库）是几乎所有业务插件的数据中枢，`tools` 是全部 `tool-*` 的注册入口，`systemPrompt` 是模型可见面的汇点，`slots`/`locale`/`connection`/`remote` 则是 UI 插件的四大公共座。`agents`、`subagents`、`llm`、`sessionPersistence`、`sessionProjections` 构成第二梯队。注意 `invariants`（227 次）是每个包 companion 插件对 `runtime-diagnostics/invariants` 的固定注册，属横切设施而非业务骨架。

## 第三节 · 按领域分组

每组列出成员（插件名 ← 包），以及组内依赖边（A → B 表示 A 的 inject 中含 B 提供的服务键）。

### core（内核：agent / loop / session / tools / system-prompt / scope）（6）

- `agents` ← `core\agent` → deps: typert
- `agentDefaultModel` ← `core\agent-default-model` → deps: 无（叶子插件）
- `agentLoop` ← `core\agent-loop` → deps: agents, sessions, llm, tools, systemPrompt, sessionPersistence
- `sessions` ← `core\session` → deps: typert
- `systemPrompt` ← `core\system-prompt` → deps: 无（叶子插件）
- `tools` ← `core\tools` → deps: systemPrompt

组内依赖：
- `core\agent-loop` → `core\agent`（via agents）
- `core\agent-loop` → `core\session`（via sessions）
- `core\agent-loop` → `core\system-prompt`（via systemPrompt）
- `core\agent-loop` → `core\tools`（via tools）
- `core\tools` → `core\system-prompt`（via systemPrompt）

> core 依赖链：`agent-loop` 是核心汇点（static inject `agents, sessions, llm, tools, systemPrompt`，运行期 `ctx.inject(['sessionPersistence'])`）；`tools`（ToolRuntime）静态注入 `systemPrompt`，把工具 schema 喂进系统提示词；`agents`、`sessions` 各自只有一个运行期 `typert` 依赖；`systemPrompt` 与 `agent-default-model` 是零依赖底座。即业务方向恒为：agent-loop → {agents, sessions, llm, tools} → systemPrompt，无反向静态边。

### context（上下文注入：instructions / file-reference / time / tmux）（6）

- `agent-instructions` ← `context\agent-instructions` → deps: 无（叶子插件）
- `fileReferences` ← `context\file-reference` → deps: 无（叶子插件）
- `index` ← `context\file-reference-local` → deps: agents, systemPrompt, tools
- `sessionReferenceResolver` ← `context\session-reference` → deps: sessionQuery
- `time-context` ← `context\time-context` → deps: agents
- `tmux-context` ← `context\tmux-context` → deps: agents

> 上下文提供方全是「挂到 agents/systemPrompt 上的叶子」：`agent-instructions` 零依赖，`time-context`/`tmux-context` 只 inject `agents`（注册每步上下文），`file-reference-local` 注入 `agents` + 运行期 `systemPrompt/tools`，`session-reference` 注入 `sessionQuery`。

### session（会话域：session-query / 标题 / 投影 / 持久化 / 遥测）（17）

- `session-checkpoint-policy` ← `session\session-checkpoint-policy` → deps: llm, sessionPersistence, sessions, tools
- `sessionPersistence` ← `session\session-persistence` → deps: 无（叶子插件）
- `index` ← `session\session-persistence-jsonl` → deps: sessions
- `index` ← `session\session-persistence-sqlite` → deps: sessions
- `sessionProjections` ← `session\session-projection` → deps: sessionProjections
- `sessionProjectionCache` ← `session\session-projection-cache` → deps: storageDomain, sessionProjections, sessionPersistence, sessions
- `session-stats` ← `session\session-stats` → deps: sessionProjections
- `sessionTelemetry` ← `session\session-telemetry` → deps: 无（叶子插件）
- `index` ← `session\session-telemetry-otel` → deps: sessions
- `sessionTitle` ← `session\session-title` → deps: sessions, sessionProjections
- `session-title-all-prompts-llm` ← `session\session-title-all-prompts-llm` → deps: sessionTitle, llm, sessions
- `session-title-first-prompt-llm` ← `session\session-title-first-prompt-llm` → deps: sessionTitle, llm, sessions
- `sessionLogDownload` ← `session-query\session-log-export` → deps: slots, locale
- `session-log-download` ← `session-query\session-log-export` → deps: commands
- `corpus` ← `session-query\session-query` → deps: sessionPersistence
- `sessionQuery` ← `session-query\session-query` → deps: sessions
- `index` ← `session-query\session-query-sqlite` → deps: sessionPersistence

组内依赖：
- `session\session-checkpoint-policy` → `session\session-persistence`（via sessionPersistence）
- `session\session-projection-cache` → `session\session-persistence`（via sessionPersistence）
- `session\session-projection-cache` → `session\session-projection`（via sessionProjections）
- `session\session-stats` → `session\session-projection`（via sessionProjections）
- `session\session-title` → `session\session-projection`（via sessionProjections）
- `session\session-title-all-prompts-llm` → `session\session-title`（via sessionTitle）
- `session\session-title-first-prompt-llm` → `session\session-title`（via sessionTitle）
- `session-query\session-query` → `session\session-persistence`（via sessionPersistence）
- `session-query\session-query-sqlite` → `session\session-persistence`（via sessionPersistence）

> 会话域以 `core/session` 的 `sessions` 为地基：持久化后端（jsonl/sqlite）静态注入 `sessions`；投影链 `sessionProjections` → `sessionProjectionCache`（→ `storageDomain`）；标题链 `sessionTitle` ← `session-title-*-llm`（注入 `sessionTitle, llm, sessions`）；`sessionQuery` 注入 `sessions` + 运行期 `sessionPersistence`。

### llm（模型适配与重试 / token 计量）（5）

- `llm` ← `llm\llm` → deps: 无（叶子插件）
- `llm-deepseek` ← `llm\llm-deepseek` → deps: llm
- `llm-pi-ai` ← `llm\llm-pi-ai` → deps: llm, authorization
- `llm-retry` ← `llm\llm-retry` → deps: agents
- `tokenMeter` ← `llm\token-meter` → deps: sessionProjections

组内依赖：
- `llm\llm-deepseek` → `llm\llm`（via llm）
- `llm\llm-pi-ai` → `llm\llm`（via llm）

> `llm` 是接口层（零依赖），`llm-deepseek`/`llm-pi-ai` 注入 `llm` 注册适配路由，`llm-retry` 只 inject `agents`，`tokenMeter` 运行期读 `sessionProjections`——全部单向下行。

### compaction（上下文压缩）（4）

- `command-compact` ← `compaction\command-compact` → deps: commands, compaction
- `compaction` ← `compaction\compaction` → deps: 无（叶子插件）
- `index` ← `compaction\compaction-basic` → deps: llm, tokenMeter, sessions
- `toolResultPruner` ← `compaction\compaction-tool-result-pruner` → deps: tokenMeter

组内依赖：
- `compaction\command-compact` → `compaction\compaction`（via compaction）

> `compaction` 抽象 seam 零依赖；`compaction-basic` 注入 `llm, tokenMeter, sessions` 做摘要压缩；`toolResultPruner` 只依赖 `tokenMeter`；`command-compact` 经 `commands` + `compaction` 挂 slash 命令。

### tool-*（工具插件族）（25）

- `tool-presentation` ← `core\agent-tool-presentation` → deps: tools, codeRuntime
- `tool-agent-team` ← `experimental\tool-agent-team` → deps: agents, agentTeams, tools, systemPrompt
- `tool-cordis` ← `extensions\tool-cordis` → deps: tools, systemPrompt, dynamicCordisRunner, cordisInspect
- `tool-fs` ← `fs\tool-fs` → deps: tools, fs, systemPrompt, attachments
- `tool-fs-search` ← `fs\tool-fs-search` → deps: tools, systemPrompt, subprocess
- `tool-str-replace-editor` ← `fs\tool-str-replace-editor` → deps: tools, fs
- `tool-goal` ← `goal\tool-goal` → deps: agents, goals, tools, systemPrompt
- `tool-ask-user` ← `interaction\tool-ask-user` → deps: tools, userQuestions
- `tool-jobs` ← `jobs\tool-jobs` → deps: tools, jobs, systemPrompt
- `tool-lsp` ← `lsp\tool-lsp` → deps: tools, lsp, systemPrompt
- `tool-session-query` ← `session-query\tool-session-query` → deps: tools, systemPrompt, sessionQuery
- `tool-bash` ← `shell\tool-bash` → deps: tools, shell, systemPrompt, shellEnv
- `tool-bash-persistent` ← `shell\tool-bash-persistent` → deps: tools, terminals
- `tool-pwsh` ← `shell\tool-pwsh` → deps: tools, shell, systemPrompt, shellEnv
- `tool-pwsh-persistent` ← `shell\tool-pwsh-persistent` → deps: tools, terminals
- `tool-skill` ← `skill\tool-skill` → deps: agents, tools, skills
- `tool-subagent` ← `subagent\tool-subagent` → deps: tools, subagents, systemPrompt
- `tool-subagent-control` ← `subagent\tool-subagent-control` → deps: tools, subagents
- `tool-subagent-list-agents` ← `subagent\tool-subagent-control` → deps: tools, subagents, agents
- `tool-subagent-report` ← `subagent\tool-subagent-report` → deps: subagents, tools, systemPrompt
- `tool-terminal` ← `terminal\tool-terminal` → deps: terminals, tools, systemPrompt
- `tool-todo` ← `todo\tool-todo` → deps: tools, sessionProjections
- `tool-web` ← `web\tool-web` → deps: tools, web, systemPrompt
- `tool-ralph` ← `workflow\tool-ralph` → deps: tools, workflowEngine, subagents, systemPrompt
- `tool-workflow` ← `workflow\tool-workflow` → deps: tools, workflowEngine, systemPrompt

> tool-* 与 `tools` 的关系：每个 tool-* 插件 `export const inject = ['tools', …]` —— `tools`（`core/tools` 的 ToolRuntime）是**唯一的工具注册/执行入口**，tool-* 在 apply 时 `ctx.tools.register(...)` 上架工具；第二固定成员是 `systemPrompt`（发布工具 schema 进系统提示词；`tool-str-replace-editor`/`tool-todo` 等少数不挂）；第三个成员是各自领域服务（`fs`/`shell`/`web`/`jobs`/`subagents`/`workflowEngine`/`skills`/`goals`…）。tool-* 之间**没有任何横向依赖**，全部是星型挂在 `tools` 上的叶子，因此增删工具插件不会牵动骨架。

### sandbox / fs / e2b（文件系统与沙箱边界）（9）

- `e2b` ← `e2b\e2b` → deps: 无（叶子插件）
- `index` ← `e2b\fs-e2b` → deps: e2b
- `index` ← `e2b\subprocess-e2b` → deps: e2b
- `fs` ← `fs\fs` → deps: 无（叶子插件）
- `fs-observation-policy` ← `fs\fs-observation-policy` → deps: 无（叶子插件）
- `index` ← `fs\fs-sandbox` → deps: sandboxPolicy
- `read-image` ← `fs\tool-fs` → deps: attachments
- `sandbox` ← `sandbox\sandbox` → deps: 无（叶子插件）
- `sandboxPolicy` ← `sandbox\sandbox-policy` → deps: systemPrompt

组内依赖：
- `e2b\fs-e2b` → `e2b\e2b`（via e2b）
- `e2b\subprocess-e2b` → `e2b\e2b`（via e2b）
- `fs\fs-sandbox` → `sandbox\sandbox-policy`（via sandboxPolicy）

> 边界三层：能力服务（`fs`/`subprocess`/`sandbox`/`e2b`）、策略层（`sandbox-policy`、`fs-observation-policy`）、实现后端（`fs-local`/`fs-sandbox`/`fs-e2b`/`subprocess-e2b`）。`fs-sandbox` 是随 bundle 常挂的文件效果边界。

### subagent（子代理驱动与工具）（7）

- `subagents` ← `subagent\subagent` → deps: agents, sessionProjections
- `subagent-acp` ← `subagent\subagent-acp` → deps: subagents, subprocess
- `subagent-claude-code` ← `subagent\subagent-claude-code` → deps: subagents, subprocess
- `subagent-codex` ← `subagent\subagent-codex` → deps: subagents, subprocess
- `subagent-dsh-sdk` ← `subagent\subagent-dsh-sdk` → deps: subagents
- `subagent-fork-in-process` ← `subagent\subagent-fork-in-process` → deps: subagents
- `subagent-spawn-in-process` ← `subagent\subagent-spawn-in-process` → deps: subagents

组内依赖：
- `subagent\subagent-acp` → `subagent\subagent`（via subagents）
- `subagent\subagent-claude-code` → `subagent\subagent`（via subagents）
- `subagent\subagent-codex` → `subagent\subagent`（via subagents）
- `subagent\subagent-dsh-sdk` → `subagent\subagent`（via subagents）
- `subagent\subagent-fork-in-process` → `subagent\subagent`（via subagents）
- `subagent\subagent-spawn-in-process` → `subagent\subagent`（via subagents）

> `subagents`（subagent 域服务）是中枢，驱动实现（spawn-in-process / fork-in-process / dsh-sdk / acp / codex / claude-code）向它注册 provider；`tool-subagent*` 全部只 inject `tools, subagents`（+ `systemPrompt`）。

### workflow（工作流执行与工具）（2）

- `workflowEngine` ← `workflow\workflow` → deps: 无（叶子插件）
- `index` ← `workflow\workflow-worker-thread` → deps: subagents

> `workflowEngine` 中枢 + `workflow-worker-thread` 实现 + `tool-workflow`/`tool-ralph` 两个模型面工具（都 inject `tools, workflowEngine, systemPrompt`）。

### goal（同会话目标）（3）

- `command-goal` ← `goal\command-goal` → deps: commands, goals
- `goals` ← `goal\goal` → deps: agents, sessionProjections
- `goal-round-driver` ← `goal\goal-round-driver` → deps: agents, goals, sessions

组内依赖：
- `goal\command-goal` → `goal\goal`（via goals）
- `goal\goal-round-driver` → `goal\goal`（via goals）

> `goals` 域服务 + `goal-round-driver`（回合驱动）+ `command-goal`（slash）+ `tool-goal`（模型面，inject `agents, goals, tools, systemPrompt`）。

### skill（技能系统）（3）

- `skills` ← `skill\skill` → deps: 无（叶子插件）
- `skill-badge` ← `skill\skill-badge` → deps: skills
- `skill-filesystem` ← `skill\skill-filesystem` → deps: skills

组内依赖：
- `skill\skill-badge` → `skill\skill`（via skills）
- `skill\skill-filesystem` → `skill\skill`（via skills）

> `skills` 域服务 + `skill-filesystem` 等来源 + `tool-skill`（inject `agents, tools, skills`）。

### storage（键值/域存储）（4）

- `storage` ← `storage\storage` → deps: 无（叶子插件）
- `storage-domain/storageDomain` ← `storage\storage-domain` → deps: storage
- `storage-json` ← `storage\storage-json` → deps: storage
- `storage-sqlite` ← `storage\storage-sqlite` → deps: storage

组内依赖：
- `storage\storage-domain` → `storage\storage`（via storage）
- `storage\storage-json` → `storage\storage`（via storage）
- `storage\storage-sqlite` → `storage\storage`（via storage）

> `storage` 抽象 + `storage-json`/`storage-sqlite` 后端 + `storage-domain`（域数据层，被 `sessionProjectionCache` 消费）。

### web（搜索/抓取提供方与工具）（5）

- `web` ← `web\web` → deps: 无（叶子插件）
- `web-fetch-http` ← `web\web-fetch-http` → deps: web
- `web-search-deepseek` ← `web\web-search-deepseek` → deps: web
- `web-search-exa` ← `web\web-search-exa` → deps: web
- `web-search-perplexity` ← `web\web-search-perplexity` → deps: web

组内依赖：
- `web\web-fetch-http` → `web\web`（via web）
- `web\web-search-deepseek` → `web\web`（via web）
- `web\web-search-exa` → `web\web`（via web）
- `web\web-search-perplexity` → `web\web`（via web）

> `web` 能力 seam（选择 searchProvider）+ 搜索提供方（`web-search-deepseek`/`-exa`/`-perplexity`）+ `web-fetch-http` + `tool-web`（inject `tools, web, systemPrompt`）。

### client-ui-*（Web 客户端 UI 插件）（58）

- `connection` ← `client\connection` → deps: 无（叶子插件）
- `client-connection` ← `client\connection` → deps: webServer, apiProxy
- `connection` ← `client\connection` → deps: 无（叶子插件）
- `client-hmr` ← `client\hmr` → deps: loader, modules
- `client-hmr` ← `client\hmr` → deps: clientModules, webServer
- `locale` ← `client\locale` → deps: slots, connection, remote, settingsScope
- `index` ← `client\locale` → deps: settings
- `modules` ← `client\modules` → deps: 无（叶子插件）
- `clientModules` ← `client\modules` → deps: webServer, loader
- `conversationEvents` ← `client\runtime` → deps: 无（叶子插件）
- `conversationViews` ← `client\runtime` → deps: 无（叶子插件）
- `index` ← `client\runtime` → deps: connection, typert, remote, remote.commands
- `sessions` ← `client\runtime` → deps: 无（叶子插件）
- `slots` ← `client\runtime` → deps: 无（叶子插件）
- `workspaces` ← `client\runtime` → deps: 无（叶子插件）
- `index` ← `client\ui-agent-preset` → deps: slots, locale, connection, remote, settingsScope, conversation, sessions, workspaces
- `index` ← `client\ui-attachment` → deps: slots
- `index` ← `client\ui-brand-official` → deps: slots
- `index` ← `client\ui-commands` → deps: inputTriggers, sessions, remote, remote.commands, locale, slots, commandUi
- `commandUi` ← `client\ui-commands` → deps: inputTriggers, sessions, remote, remote.commands
- `apply` ← `client\ui-conversation` → deps: slots, layout, sessions, workspaces, locale, connection, remote, settingsScope, conversationEvents, conversationViews
- `conversation` ← `client\ui-conversation` → deps: 无（叶子插件）
- `index` ← `client\ui-conversation` → deps: settings
- `chatFileMentions` ← `client\ui-deliverables` → deps: slots, locale, conversationEvents, connection
- `index` ← `client\ui-deliverables` → deps: systemPrompt
- `index` ← `client\ui-directory-picker-browse` → deps: slots, workspaces, locale
- `index` ← `client\ui-directory-picker-native` → deps: slots, workspaces
- `index` ← `client\ui-goal` → deps: slots, sessions, remote, remote.goals, locale, conversationEvents
- `index` ← `client\ui-input-trigger` → deps: sessions, locale, slots, inputTriggers
- `inputTriggers` ← `client\ui-input-trigger` → deps: sessions
- `index` ← `client\ui-jobs` → deps: sessions, slots, locale
- `layout` ← `client\ui-layout` → deps: slots, theme
- `index` ← `client\ui-message-feedback` → deps: slots, remote, remote.messageFeedback, locale
- `index` ← `client\ui-model-selection` → deps: commandUi, connection, locale, sessions, slots, remote, modelDirectories
- `modelDirectories` ← `client\ui-model-selection` → deps: connection, sessions, remote
- `index` ← `client\ui-permission-presets` → deps: commandUi, sessions, slots, locale, connection, remote, settingsScope, settingsSchema
- `index` ← `client\ui-plan` → deps: slots, remote, remote.commands, locale
- `index` ← `client\ui-reference` → deps: inputTriggers, locale, remote, remote.fileReferences, remote.sessionReferenceResolver
- `uiRenderer` ← `client\ui-renderer` → deps: slots, sessions
- `index` ← `client\ui-settings` → deps: connection, remote
- `settingsSchema` ← `client\ui-settings` → deps: 无（叶子插件）
- `settingsScope` ← `client\ui-settings` → deps: 无（叶子插件）
- `index` ← `client\ui-settings-general` → deps: slots, locale, connection, settingsScope
- `index` ← `client\ui-settings-general` → deps: settings
- `index` ← `client\ui-settings-models` → deps: slots, locale, connection, remote, settingsScope, settingsSchema
- `index` ← `client\ui-settings-plugin-inventory` → deps: slots, locale, remote, remote.pluginInventory
- `index` ← `client\ui-settings-plugins` → deps: slots, locale, connection, remote, settingsScope
- `index` ← `client\ui-sidebar` → deps: slots, layout, sessions, workspaces, locale
- `index` ← `client\ui-skill` → deps: inputTriggers, connection, sessions, slots, locale, remote
- `index` ← `client\ui-subagent` → deps: sessions, slots, locale
- `theme` ← `client\ui-theme` → deps: slots, locale, connection, remote, settingsScope
- `index` ← `client\ui-theme` → deps: settings
- `apply` ← `client\ui-tool` → deps: slots, connection
- `index` ← `client\ui-trajectory` → deps: slots, conversationEvents, conversationViews, sessions, locale
- `index` ← `client\ui-user-questions` → deps: slots, locale
- `index` ← `client\ui-workflow-run` → deps: conversationEvents, slots, sessions, locale
- `index` ← `client\ui-workspace` → deps: slots, sessions, workspaces, locale, connection
- `boot` ← `client\web` → deps: uiRenderer

组内依赖：
- `client\hmr` → `client\modules`（via clientModules）
- `client\hmr` → `client\modules`（via modules）
- `client\locale` → `client\connection`（via connection）
- `client\locale` → `client\runtime`（via slots）
- `client\locale` → `client\ui-settings`（via settingsScope）
- `client\runtime` → `client\connection`（via connection）
- `client\ui-agent-preset` → `client\connection`（via connection）
- `client\ui-agent-preset` → `client\locale`（via locale）
- `client\ui-agent-preset` → `client\runtime`（via sessions）
- `client\ui-agent-preset` → `client\runtime`（via slots）
- `client\ui-agent-preset` → `client\runtime`（via workspaces）
- `client\ui-agent-preset` → `client\ui-conversation`（via conversation）
- `client\ui-agent-preset` → `client\ui-settings`（via settingsScope）
- `client\ui-attachment` → `client\runtime`（via slots）
- `client\ui-brand-official` → `client\runtime`（via slots）
- `client\ui-commands` → `client\locale`（via locale）
- `client\ui-commands` → `client\runtime`（via sessions）
- `client\ui-commands` → `client\runtime`（via slots）
- `client\ui-commands` → `client\ui-input-trigger`（via inputTriggers）
- `client\ui-conversation` → `client\connection`（via connection）
- `client\ui-conversation` → `client\locale`（via locale）
- `client\ui-conversation` → `client\runtime`（via conversationEvents）
- `client\ui-conversation` → `client\runtime`（via conversationViews）
- `client\ui-conversation` → `client\runtime`（via sessions）
- `client\ui-conversation` → `client\runtime`（via slots）
- `client\ui-conversation` → `client\runtime`（via workspaces）
- `client\ui-conversation` → `client\ui-layout`（via layout）
- `client\ui-conversation` → `client\ui-settings`（via settingsScope）
- `client\ui-deliverables` → `client\connection`（via connection）
- `client\ui-deliverables` → `client\locale`（via locale）
- `client\ui-deliverables` → `client\runtime`（via conversationEvents）
- `client\ui-deliverables` → `client\runtime`（via slots）
- `client\ui-directory-picker-browse` → `client\locale`（via locale）
- `client\ui-directory-picker-browse` → `client\runtime`（via slots）
- `client\ui-directory-picker-browse` → `client\runtime`（via workspaces）
- `client\ui-directory-picker-native` → `client\runtime`（via slots）
- `client\ui-directory-picker-native` → `client\runtime`（via workspaces）
- `client\ui-goal` → `client\locale`（via locale）
- `client\ui-goal` → `client\runtime`（via conversationEvents）
- `client\ui-goal` → `client\runtime`（via sessions）
- `client\ui-goal` → `client\runtime`（via slots）
- `client\ui-input-trigger` → `client\locale`（via locale）
- `client\ui-input-trigger` → `client\runtime`（via sessions）
- `client\ui-input-trigger` → `client\runtime`（via slots）
- `client\ui-jobs` → `client\locale`（via locale）
- `client\ui-jobs` → `client\runtime`（via sessions）
- `client\ui-jobs` → `client\runtime`（via slots）
- `client\ui-layout` → `client\runtime`（via slots）
- `client\ui-layout` → `client\ui-theme`（via theme）
- `client\ui-message-feedback` → `client\locale`（via locale）
- `client\ui-message-feedback` → `client\runtime`（via slots）
- `client\ui-model-selection` → `client\connection`（via connection）
- `client\ui-model-selection` → `client\locale`（via locale）
- `client\ui-model-selection` → `client\runtime`（via sessions）
- `client\ui-model-selection` → `client\runtime`（via slots）
- `client\ui-model-selection` → `client\ui-commands`（via commandUi）
- `client\ui-permission-presets` → `client\connection`（via connection）
- `client\ui-permission-presets` → `client\locale`（via locale）
- `client\ui-permission-presets` → `client\runtime`（via sessions）
- `client\ui-permission-presets` → `client\runtime`（via slots）
- `client\ui-permission-presets` → `client\ui-commands`（via commandUi）
- `client\ui-permission-presets` → `client\ui-settings`（via settingsSchema）
- `client\ui-permission-presets` → `client\ui-settings`（via settingsScope）
- `client\ui-plan` → `client\locale`（via locale）
- `client\ui-plan` → `client\runtime`（via slots）
- `client\ui-reference` → `client\locale`（via locale）
- `client\ui-reference` → `client\ui-input-trigger`（via inputTriggers）
- `client\ui-renderer` → `client\runtime`（via sessions）
- `client\ui-renderer` → `client\runtime`（via slots）
- `client\ui-settings` → `client\connection`（via connection）
- `client\ui-settings-general` → `client\connection`（via connection）
- `client\ui-settings-general` → `client\locale`（via locale）
- `client\ui-settings-general` → `client\runtime`（via slots）
- `client\ui-settings-general` → `client\ui-settings`（via settingsScope）
- `client\ui-settings-models` → `client\connection`（via connection）
- `client\ui-settings-models` → `client\locale`（via locale）
- `client\ui-settings-models` → `client\runtime`（via slots）
- `client\ui-settings-models` → `client\ui-settings`（via settingsSchema）
- `client\ui-settings-models` → `client\ui-settings`（via settingsScope）
- `client\ui-settings-plugin-inventory` → `client\locale`（via locale）
- `client\ui-settings-plugin-inventory` → `client\runtime`（via slots）
- `client\ui-settings-plugins` → `client\connection`（via connection）
- `client\ui-settings-plugins` → `client\locale`（via locale）
- `client\ui-settings-plugins` → `client\runtime`（via slots）
- `client\ui-settings-plugins` → `client\ui-settings`（via settingsScope）
- `client\ui-sidebar` → `client\locale`（via locale）
- `client\ui-sidebar` → `client\runtime`（via sessions）
- `client\ui-sidebar` → `client\runtime`（via slots）
- `client\ui-sidebar` → `client\runtime`（via workspaces）
- `client\ui-sidebar` → `client\ui-layout`（via layout）
- `client\ui-skill` → `client\connection`（via connection）
- `client\ui-skill` → `client\locale`（via locale）
- `client\ui-skill` → `client\runtime`（via sessions）
- `client\ui-skill` → `client\runtime`（via slots）
- `client\ui-skill` → `client\ui-input-trigger`（via inputTriggers）
- `client\ui-subagent` → `client\locale`（via locale）
- `client\ui-subagent` → `client\runtime`（via sessions）
- `client\ui-subagent` → `client\runtime`（via slots）
- `client\ui-theme` → `client\connection`（via connection）
- `client\ui-theme` → `client\locale`（via locale）
- `client\ui-theme` → `client\runtime`（via slots）
- `client\ui-theme` → `client\ui-settings`（via settingsScope）
- `client\ui-tool` → `client\connection`（via connection）
- `client\ui-tool` → `client\runtime`（via slots）
- `client\ui-trajectory` → `client\locale`（via locale）
- `client\ui-trajectory` → `client\runtime`（via conversationEvents）
- `client\ui-trajectory` → `client\runtime`（via conversationViews）
- `client\ui-trajectory` → `client\runtime`（via sessions）
- `client\ui-trajectory` → `client\runtime`（via slots）
- `client\ui-user-questions` → `client\locale`（via locale）
- `client\ui-user-questions` → `client\runtime`（via slots）
- `client\ui-workflow-run` → `client\locale`（via locale）
- `client\ui-workflow-run` → `client\runtime`（via conversationEvents）
- `client\ui-workflow-run` → `client\runtime`（via sessions）
- `client\ui-workflow-run` → `client\runtime`（via slots）
- `client\ui-workspace` → `client\connection`（via connection）
- `client\ui-workspace` → `client\locale`（via locale）
- `client\ui-workspace` → `client\runtime`（via sessions）
- `client\ui-workspace` → `client\runtime`（via slots）
- `client\ui-workspace` → `client\runtime`（via workspaces）
- `client\web` → `client\ui-renderer`（via uiRenderer）

> ui-* 的共同依赖：42 个 ui-* 记录的 inject **交集为空**（没有任何一个服务被全部 ui 插件依赖），但高度趋同——`slots`（30）、`locale`（25）、`sessions`（18）、`remote`（17）、`connection`（14）是五强，其后是 `settingsScope`（7）、`workspaces`（6）、`inputTriggers`（5）、`conversationEvents`（5）、`commandUi`（3）。模式：UI 插件只依赖「槽位 + 文案 + 会话镜像 + RPC 远端」四类公共座，其余一律走 `slots` 动态插槽互不感知，因此 ui-* 之间几乎零横向依赖。

### 其他（boot / bundle / host / shell / interaction / credentials / acp / mcp / guard / jobs / extensions / preset / util / workspace / experimental / examples …）（70）

- `acp` ← `acp\acp` → deps: agents
- `remote` ← `api\gateway` → deps: typert, connection
- `typertGateway` ← `api\gateway` → deps: typert, connection
- `agent-lookup` ← `api\remotes` → deps: typert
- `index` ← `api\remotes` → deps: remote
- `attachments` ← `attachment\attachment` → deps: 无（叶子插件）
- `dshHomePath` ← `boot\app-boot` → deps: 无（叶子插件）
- `cmdlineArgs/appExit` ← `boot\cmdline` → deps: 无（叶子插件）
- `headless-runner` ← `bundle\headless` → deps: agentDefaultModel, agents, sessions
- `headless-startup` ← `bundle\headless` → deps: cmdlineArgs
- `web-app` ← `bundle\web-app` → deps: webServer, systemPrompt, shellEnv
- `web-startup` ← `bundle\web-app` → deps: cmdlineArgs
- `codeRuntime` ← `code-runtime\code-runtime` → deps: 无（叶子插件）
- `authorization` ← `credentials\authorization` → deps: credentials
- `credentials` ← `credentials\credentials` → deps: 无（叶子插件）
- `acp-demo` ← `examples\acp-demo` → deps: 无（叶子插件）
- `agent-spine-demo` ← `examples\agent-spine-demo` → deps: 无（叶子插件）
- `agentTeams` ← `experimental\agent-team` → deps: agents, sessions, sessionPersistence, subagents
- `cordis-client-runner/dynamicCordisRunner` ← `extensions\cordis-client-runner` → deps: loader, modules, slots, remote, remote.dynamicCordisRunner
- `cordisInspect` ← `extensions\cordis-client-runner` → deps: 无（叶子插件）
- `timer` ← `extensions\cordis-client-runner` → deps: 无（叶子插件）
- `guard` ← `extensions\cordis-host-runner` → deps: bash, tools
- `dynamicCordisRunner` ← `extensions\cordis-host-runner` → deps: tools
- `cordisInspect` ← `extensions\cordis-host-runner` → deps: 无（叶子插件）
- `api-catalog` ← `extensions\tool-cordis` → deps: 无（叶子插件）
- `prompt` ← `extensions\tool-cordis` → deps: serviceName, requiredService
- `index` ← `extensions\ui-cordis` → deps: slots, locale, inputTriggers, remote, remote.dynamicCordisRunner, dynamicCordisRunner
- `command-feedback` ← `feedback\command-feedback` → deps: commands
- `messageFeedback` ← `feedback\message-feedback` → deps: storageDomain, sessionPersistence, sessions
- `repeat-tool-reminder` ← `guard\repeat-tool-reminder` → deps: 无（叶子插件）
- `timeout-policy` ← `guard\timeout-policy` → deps: tools
- `hooks-claude-code` ← `hooks\hooks-claude-code` → deps: shell
- `hooks-codex` ← `hooks\hooks-codex` → deps: shell
- `api-proxy` ← `host\apiproxy` → deps: sessionProjections, attachments
- `apiProxy` ← `host\apiproxy` → deps: agentDefaultModel, agents, attachments, directoryPicker, llm, sessions, subagents, sessionQuery, tools, userQuestions, workspaceRegistry
- `directoryPicker` ← `host\directory-picker` → deps: 无（叶子插件）
- `directory-picker-auto` ← `host\directory-picker-auto` → deps: webServer, loader
- `frontend-static` ← `host\frontend-static` → deps: webServer
- `pluginInventory` ← `host\plugin-inventory` → deps: loader
- `webServer` ← `host\webserver` → deps: 无（叶子插件）
- `commands/commands` ← `interaction\commands` → deps: 无（叶子插件）
- `permissionPresets` ← `interaction\permission-presets` → deps: shell, approval, sessions, sessionProjections, commands
- `approval` ← `interaction\user-approval` → deps: systemPrompt
- `userQuestions` ← `interaction\user-questions` → deps: 无（叶子插件）
- `jobs` ← `jobs\jobs` → deps: 无（叶子插件）
- `lsp` ← `lsp\lsp` → deps: 无（叶子插件）
- `lsp-stdio` ← `lsp\lsp-stdio` → deps: fs, lsp, subprocess
- `mcp-client` ← `mcp\mcp-client` → deps: tools
- `planMode` ← `plan\plan-mode` → deps: tools, systemPrompt, sessionProjections, commands
- `agentPresets` ← `preset\agent-presets` → deps: loader, settings
- `persona` ← `preset\persona` → deps: systemPrompt
- `invariants` ← `runtime-diagnostics\invariants` → deps: 无（叶子插件）
- `schedule` ← `schedule\schedule` → deps: agents, sessions, tools, sessionPersistence
- `sdk-jsonrpc-server` ← `sdk\server` → deps: agents
- `settings` ← `settings\settings` → deps: settings
- `index` ← `shell\bash-local` → deps: subprocess
- `index` ← `shell\pwsh-local` → deps: subprocess
- `shell` ← `shell\shell` → deps: 无（叶子插件）
- `shell-env/shellEnv` ← `shell\shell-env` → deps: 无（叶子插件）
- `spillStore` ← `spill\spill` → deps: 无（叶子插件）
- `spill-policy` ← `spill\spill-policy` → deps: tools
- `subprocess` ← `subprocess\subprocess` → deps: 无（叶子插件）
- `terminals` ← `terminal\terminal` → deps: 无（叶子插件）
- `terminal-bash` ← `terminal\terminal-bash` → deps: terminals, sandboxPolicy, subprocess
- `sessions/workspaces` ← `test-support\client-runtime` → deps: 无（叶子插件）
- `remote` ← `test-support\client-runtime` → deps: 无（叶子插件）
- `llm-replay` ← `test-support\llm-replay` → deps: llm
- `typert-loader` ← `typert\loader` → deps: typert, loader
- `typert` ← `typert\registry` → deps: 无（叶子插件）
- `workspaceRegistry` ← `workspace\workspace` → deps: storageDomain, sessionPersistence

组内依赖：
- `api\gateway` → `typert\registry`（via typert）
- `api\remotes` → `api\gateway`（via remote）
- `api\remotes` → `test-support\client-runtime`（via remote）
- `api\remotes` → `typert\registry`（via typert）
- `bundle\headless` → `boot\cmdline`（via cmdlineArgs）
- `bundle\headless` → `test-support\client-runtime`（via sessions）
- `bundle\web-app` → `boot\cmdline`（via cmdlineArgs）
- `bundle\web-app` → `host\webserver`（via webServer）
- `bundle\web-app` → `shell\shell-env`（via shellEnv）
- `credentials\authorization` → `credentials\credentials`（via credentials）
- `experimental\agent-team` → `test-support\client-runtime`（via sessions）
- `extensions\cordis-client-runner` → `api\gateway`（via remote）
- `extensions\cordis-client-runner` → `test-support\client-runtime`（via remote）
- `extensions\ui-cordis` → `api\gateway`（via remote）
- `extensions\ui-cordis` → `extensions\cordis-client-runner`（via dynamicCordisRunner）
- `extensions\ui-cordis` → `extensions\cordis-host-runner`（via dynamicCordisRunner）
- `extensions\ui-cordis` → `test-support\client-runtime`（via remote）
- `feedback\command-feedback` → `interaction\commands`（via commands）
- `feedback\message-feedback` → `test-support\client-runtime`（via sessions）
- `hooks\hooks-claude-code` → `shell\shell`（via shell）
- `hooks\hooks-codex` → `shell\shell`（via shell）
- `host\apiproxy` → `attachment\attachment`（via attachments）
- `host\apiproxy` → `host\directory-picker`（via directoryPicker）
- `host\apiproxy` → `interaction\user-questions`（via userQuestions）
- `host\apiproxy` → `test-support\client-runtime`（via sessions）
- `host\apiproxy` → `workspace\workspace`（via workspaceRegistry）
- `host\directory-picker-auto` → `host\webserver`（via webServer）
- `host\frontend-static` → `host\webserver`（via webServer）
- `interaction\permission-presets` → `interaction\commands`（via commands）
- `interaction\permission-presets` → `interaction\user-approval`（via approval）
- `interaction\permission-presets` → `shell\shell`（via shell）
- `interaction\permission-presets` → `test-support\client-runtime`（via sessions）
- `lsp\lsp-stdio` → `lsp\lsp`（via lsp）
- `lsp\lsp-stdio` → `subprocess\subprocess`（via subprocess）
- `plan\plan-mode` → `interaction\commands`（via commands）
- `preset\agent-presets` → `settings\settings`（via settings）
- `schedule\schedule` → `test-support\client-runtime`（via sessions）
- `shell\bash-local` → `subprocess\subprocess`（via subprocess）
- `shell\pwsh-local` → `subprocess\subprocess`（via subprocess）
- `terminal\terminal-bash` → `subprocess\subprocess`（via subprocess）
- `terminal\terminal-bash` → `terminal\terminal`（via terminals）
- `typert\loader` → `typert\registry`（via typert）

> 其余为装配/宿主/交互/凭据等支撑域：boot（app-boot、cmdline）、bundle（base/headless/web-app，纯 cordis.patch.yml 组合层）、host（webserver、apiproxy、plugin-inventory、directory-picker）、shell（shell/shell-env）、interaction（commands、user-approval、user-questions、permission-presets、tool-ask-user）、credentials、acp、mcp、guard（repeat-tool-reminder、timeout-policy）、jobs、extensions（cordis 双端 runner、tool-cordis）、preset（persona、agent-presets）、util、workspace、spill、terminal、lsp、plan、settings、typert、code-runtime、attachment、feedback、identity、schedule、typert、experimental、examples、test-support。

## 第四节 · 可疑的循环依赖与孤儿插件

### 4.1 循环依赖

包级依赖图（节点=包，边=「A 的 inject 命中 B 提供的服务键」）用 DFS 全遍历检测。在把**同名服务键的多提供方**都展开为边之后，报出以下回边：

- `client\runtime -> client\connection -> host\apiproxy -> client\runtime`
- `client\runtime -> client\connection -> host\apiproxy -> core\session -> client\runtime`
- `client\runtime -> client\connection -> host\apiproxy -> session-query\session-query -> client\runtime`
- `client\runtime -> client\connection -> host\apiproxy -> core\tools -> client\runtime`

**逐条核实后，全部是 host/client 双端镜像造成的假环，不是真实循环依赖**：

- `sessions` 这个服务键有**两个提供方**：`core\session`（host 侧事件溯源会话库，`super(ctx, 'sessions')`）和 `client\runtime\src\client\sessions\service.ts`（浏览器侧镜像服务）。同理 `connection` 在 `client\connection` 的 host 端与 client 端各有一个 `src/index.ts` 提供一次，`slots`/`workspaces`/`conversationEvents`/`conversationViews` 均由 `client\runtime` 的浏览器半边提供。
- `host\apiproxy`（remote RPC 网关）静态注入 `sessions`、`sessionQuery`、`tools`；`client\connection` 注入 `apiProxy`；`client\runtime` 注入 `connection`。把 host 剖面（`core/session`、`core/tools`、`session-query/session-query`、`host/apiproxy`）与 browser 剖面（`client/runtime`、`client/connection`）分开看，两个剖面各自都是无环 DAG，回边只在“同名键被两个剖面各提供一次”被错误缝合时才出现。
- 这也正是仓库里 `cordis-host-runner` / `cordis-client-runner` 注释所说的「两个半边在各自程序里编译、`Context` 合并的是不同服务键」的设计：静态提取无法区分半边，是提取方法的局限而非代码的环。

需要留意的“弱耦合环”风险点（非硬环，但方向上互相可达）：
- `tools` ↔ `systemPrompt`：`ToolRuntime` 静态注入 `systemPrompt`（把工具 schema 喂给系统提示词），而 README 声明 `SystemPrompt` 反向通过 `ctx.systemPrompt.tools()` 消费工具目录——第二跳走的是运行期方法调用而非 inject，静态图上看是单向边，但语义上互相感知，改动任意一侧都要回归另一侧。
- `slots` / `locale` / `theme` 等 UI 插槽服务被 `ui-*` 大量 inject，同时槽位的“返回插件”又反向注入 `slots`（`ui-slots` 动态键机制）——动态键 `surface.*` 让静态提取无法闭合，属设计上的运行期环。

### 4.2 孤儿插件（没人 inject 它，也不 inject 核心）

判定标准：不含任何实质 inject（`invariants` 不计），且其提供的服务键/插件名没有任何其他包 inject。这些是“自含入口型”插件（工具/命令/启动器），不构成骨架风险，但没有下游消费者意味着删掉它们不影响任何别的插件：

| 插件名 | 包 | 功能 |
|---|---|---|
| app-boot（无 name/服务键导出，文件: index.ts）（provide: dshHomePath） | `boot\app-boot` | Shared boot glue for the app bins: .env loading, fail-loud Loader guards, snapshot-aware c… |
| agent-instructions（组合id: agent-instructions） | `context\agent-instructions` | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| fileReferences（服务键: fileReferences） | `context\file-reference` | File-reference discovery contract and shared @file grammar |
| acp-demo | `examples\acp-demo` | ACP automation server app: agent spine + JSONL persistence + ACP transport, with a JSON-RP… |
| agent-spine-demo | `examples\agent-spine-demo` | The default executor-less/UI-less agent spine with fallback session titles, provider-route… |
| timer（组合id: cordis-client-runner；服务键: timer） | `extensions\cordis-client-runner` | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation,… |
| ApprovalService, LlmRuntime, SubagentRuntime, SystemPrompt, ToolRuntime（类: ApprovalService/LlmRuntime/SubagentRuntime/SystemPrompt/ToolRuntime） | `extensions\tool-cordis` | Self-referential cordis toolset: inspect the live runtime, mount and dispose model-written… |
| fs-observation-policy（组合id: fs-observation-policy） | `fs\fs-observation-policy` | File-context policy plugin for the DeepSeek Harness — observed-state, read-before-edit, an… |
| repeat-tool-reminder（组合id: repeat-tool-reminder） | `guard\repeat-tool-reminder` | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool ca… |
| sandbox（服务键: sandbox） | `sandbox\sandbox` | Abstract process-sandbox seam (ctx.sandbox) for the DeepSeek Harness: same-world confineme… |
| sessionTelemetry（服务键: sessionTelemetry） | `session\session-telemetry` | SessionTelemetryBackend seam for the DeepSeek Harness: session-event capture, projection, … |
| spillStore（服务键: spillStore） | `spill\spill` | Abstract spill storage seam (ctx.spillStore) for the DeepSeek Harness — save oversized too… |

### 4.3 组合孤儿（源码存在但没有被任何 cordis.patch.yml 装配）

以下包含实验/示例/备选实现，未进入 shipped 组合：

- `examples/*`（acp-demo、agent-spine-demo、jsonrpc-demo）——示例插件，按需手载。
- `experimental/*`（agent-team、tool-agent-team）——实验域，未进 base/web-app 组合。
- 各种“备选实现”：`storage-json` vs `storage-sqlite`、`session-persistence-jsonl` vs `session-persistence-sqlite`、`session-query-sqlite`（默认 `openAt: never`）、`web-search-exa`/`web-search-perplexity`/`web-fetch-http`、`e2b/*`、`subagent-codex`/`subagent-claude-code`/`subagent-acp`/`subagent-dsh-sdk`（自带 cordis.patch.yml 供特定 profile 叠加）、`tool-bash-persistent`/`tool-pwsh-persistent`、`skill-badge`（patch 中 `disabled: true`）。

### 4.4 无仓库内提供方的注入目标（框架/远端服务）

- `loader` × 7（注入方：client\hmr, client\modules, extensions\cordis-client-runner）
- `remote.commands` × 4（注入方：client\runtime, client\ui-commands, client\ui-plan）
- `remote.dynamicCordisRunner` × 2（注入方：extensions\cordis-client-runner, extensions\ui-cordis）
- `remote.goals` × 1（注入方：client\ui-goal）
- `remote.messageFeedback` × 1（注入方：client\ui-message-feedback）
- `remote.sessionReferenceResolver` × 1（注入方：client\ui-reference）
- `bash` × 1（注入方：extensions\cordis-host-runner）
- `serviceName` × 1（注入方：extensions\tool-cordis）
- `remote.fileReferences` × 1（注入方：client\ui-reference）
- `requiredService` × 1（注入方：extensions\tool-cordis）
- `remote.pluginInventory` × 1（注入方：client\ui-settings-plugin-inventory）

## 附录 A · companion invariant 插件（227 个）

每个包都带一个 `src/invariant.ts` 伴随插件：`export const name = '<pkg>-invariant'`、`export const inject = ['invariants']`、`apply(ctx)` 向 `invariants` 注册该包的不变量断言。它们是全仓库唯一的 `invariants` 消费者（227 次），也是每个包的“契约自检”入口。清单：

- **acp**（1）：acp-invariant
- **api**（2）：api-gateway-invariant、api-remotes-invariant
- **attachment**（2）：attachment-invariant、attachment-local-invariant
- **boot**（2）：app-boot-invariant、cmdline-invariant
- **bundle**（3）：base-bundle-invariant、headless-invariant、web-app-invariant
- **client**（40）：client-connection-invariant、client-hmr-invariant、client-locale-invariant、client-modules-invariant、client-runtime-invariant、client-ui-agent-preset-invariant、client-ui-attachment-invariant、client-ui-brand-official-invariant、client-ui-commands-invariant、client-ui-conversation-invariant、client-ui-deliverables-invariant、client-ui-directory-picker-browse-invariant、client-ui-directory-picker-native-invariant、client-ui-goal-invariant、client-ui-input-trigger-invariant、client-ui-jobs-invariant、client-ui-layout-invariant、client-ui-feedback-invariant、client-ui-model-selection-invariant、client-ui-permission-presets-invariant、client-ui-plan-invariant、client-ui-primitives-invariant、client-ui-reference-invariant、client-ui-renderer-invariant、client-ui-settings-invariant、client-ui-settings-general-invariant、client-ui-settings-models-invariant、client-ui-settings-plugin-inventory-invariant、client-ui-settings-plugins-invariant、client-ui-sidebar-invariant、client-ui-skill-invariant、client-ui-slots-invariant、client-ui-subagent-invariant、client-ui-theme-invariant、client-ui-tool-invariant、client-ui-trajectory-invariant、client-ui-user-questions-invariant、client-ui-workflow-run-invariant、client-ui-workspace-invariant、client-web-invariant
- **code-runtime**（3）：code-runtime-invariant、code-runtime-python-invariant、code-runtime-worker-thread-invariant
- **compaction**（4）：command-compact-invariant、compaction-invariant、compaction-basic-invariant、compaction-tool-result-pruner-invariant
- **context**（6）：workspace-context-invariant、file-reference-invariant、file-reference-local-invariant、session-reference-invariant、time-context-invariant、tmux-context-invariant
- **core**（8）：agent-invariant、agent-default-model-invariant、agent-loop-invariant、tool-presentation-invariant、scope-invariant、session-invariant、system-prompt-invariant、tools-invariant
- **credentials**（3）：authorization-invariant、credentials-invariant、credentials-local-invariant
- **e2b**（3）：e2b-invariant、fs-e2b-invariant、subprocess-e2b-invariant
- **examples**（3）：acp-demo-invariant、agent-spine-demo-invariant、sdk-jsonrpc-demo-invariant
- **experimental**（2）：team-invariant、tool-team-invariant
- **extensions**（4）：cordis-client-runner-invariant、cordis-host-runner-invariant、tool-cordis-invariant、client-ui-cordis-invariant
- **feedback**（2）：command-feedback-invariant、message-feedback-invariant
- **fs**（7）：fs-invariant、fs-local-invariant、fs-observation-policy-invariant、fs-sandbox-invariant、tool-fs-invariant、tool-fs-search-invariant、tool-str-replace-editor-invariant
- **goal**（4）：command-goal-invariant、goal-invariant、goal-round-driver-invariant、tool-goal-invariant
- **guard**（2）：repeat-tool-reminder-invariant、timeout-policy-invariant
- **hooks**（3）：hook-protocol-invariant、hooks-claude-code-invariant、hooks-codex-invariant
- **host**（8）：host-apiproxy-invariant、host-directory-picker-invariant、host-directory-picker-auto-invariant、host-directory-picker-browse-invariant、host-directory-picker-native-invariant、host-frontend-static-invariant、host-plugin-inventory-invariant、host-webserver-invariant
- **identity**（1）：anonymous-user-id-invariant
- **interaction**（5）：commands-invariant、permission-presets-invariant、tool-ask-user-invariant、user-approval-invariant、user-questions-invariant
- **jobs**（3）：jobs-invariant、jobs-local-invariant、tool-jobs-invariant
- **llm**（5）：llm-invariant、llm-deepseek-invariant、llm-pi-ai-invariant、llm-retry-invariant、token-meter-invariant
- **lsp**（3）：lsp-invariant、lsp-stdio-invariant、tool-lsp-invariant
- **mcp**（1）：mcp-client-invariant
- **plan**（1）：plan-mode-invariant
- **preset**（2）：agent-presets-invariant、persona-invariant
- **runtime-diagnostics**（1）：invariants-invariant
- **sandbox**（4）：sandbox-invariant、sandbox-local-invariant、sandbox-policy-invariant、sandbox-windows-acl-invariant
- **schedule**（1）：tool-schedule-invariant
- **sdk**（3）：sdk-client-invariant、sdk-protocol-invariant、sdk-jsonrpc-server-invariant
- **session**（13）：session-checkpoint-policy-invariant、session-persistence-invariant、session-persistence-jsonl-invariant、session-persistence-sqlite-invariant、session-projection-invariant、session-projection-cache-invariant、session-stats-invariant、session-telemetry-invariant、session-telemetry-otel-invariant、session-title-invariant、session-title-all-prompts-llm-invariant、session-title-first-prompt-llm-invariant、session-title-llm-invariant
- **session-query**（4）：session-export-invariant、session-query-invariant、session-query-sqlite-invariant、tool-session-query-invariant
- **settings**（2）：settings-invariant、settings-file-invariant
- **shell**（10）：bash-local-invariant、bash-sandbox-invariant、pwsh-local-invariant、pwsh-sandbox-invariant、shell-invariant、shell-env-invariant、tool-bash-invariant、tool-bash-persistent-invariant、tool-pwsh-invariant、tool-pwsh-persistent-invariant
- **skill**（4）：skill-invariant、skill-badge-invariant、skill-filesystem-invariant、tool-skill-invariant
- **spill**（3）：spill-invariant、spill-local-invariant、spill-policy-invariant
- **storage**（4）：storage-invariant、storage-domain-invariant、storage-json-invariant、storage-sqlite-invariant
- **subagent**（11）：subagent-invariant、subagent-acp-invariant、subagent-claude-code-invariant、subagent-codex-invariant、subagent-dsh-sdk-invariant、subagent-fork-in-process-invariant、subagent-in-process-driver-invariant、subagent-spawn-in-process-invariant、tool-subagent-invariant、tool-subagent-control-invariant、tool-subagent-report-invariant
- **subprocess**（2）：subprocess-invariant、subprocess-local-invariant
- **terminal**（3）：terminal-invariant、terminal-bash-invariant、tool-terminal-invariant
- **test-support**（6）：acp-snapshot-invariant、agent-loop-testkit-invariant、client-test-runtime-invariant、llm-mock-server-invariant、llm-replay-invariant、loader-smoke-invariant
- **todo**（1）：tool-todo-invariant
- **typert**（4）：typert-generator-invariant、typert-loader-invariant、typert-protocol-invariant、typert-registry-invariant
- **util**（7）：atomic-write-invariant、brand-invariant、home-paths-invariant、launch-environment-invariant、native-command-invariant、output-retention-invariant、timeout-invariant
- **web**（6）：tool-web-invariant、web-invariant、web-fetch-http-invariant、web-search-deepseek-invariant、web-search-exa-invariant、web-search-perplexity-invariant
- **workflow**（4）：tool-ralph-invariant、tool-workflow-invariant、workflow-invariant、workflow-worker-thread-invariant
- **workspace**（1）：workspace-invariant

## 附录 B · bundle 组合表（cordis.patch.yml：id → npm 包）

### bundle/base

| 组合 id | npm 包 |
|---|---|
| `agent` | `@deepseek-ai/dsh-agent` |
| `agent-default-model` | `@deepseek-ai/dsh-agent-default-model` |
| `agent-instructions` | `@deepseek-ai/dsh-agent-instructions` |
| `agent-loop` | `@deepseek-ai/dsh-agent-loop` |
| `approval` | `@deepseek-ai/dsh-user-approval` |
| `attachment-local` | `@deepseek-ai/dsh-attachment-local` |
| `bash-sandbox` | `@deepseek-ai/dsh-bash-sandbox` |
| `command-compact` | `@deepseek-ai/dsh-command-compact` |
| `command-feedback` | `@deepseek-ai/dsh-command-feedback` |
| `command-goal` | `@deepseek-ai/dsh-command-goal` |
| `commands` | `@deepseek-ai/dsh-commands` |
| `compaction-basic` | `@deepseek-ai/dsh-compaction-basic` |
| `credentials` | `@deepseek-ai/dsh-credentials-local` |
| `fs-observation-policy` | `@deepseek-ai/dsh-fs-observation-policy` |
| `fs-sandbox` | `@deepseek-ai/dsh-fs-sandbox` |
| `goal` | `@deepseek-ai/dsh-goal` |
| `goal-round-driver` | `@deepseek-ai/dsh-goal-round-driver` |
| `hmr` | `@deepseek-ai/cordis-plugin-hmr` |
| `jobs` | `@deepseek-ai/dsh-jobs-local` |
| `llm` | `@deepseek-ai/dsh-llm` |
| `llm-deepseek` | `@deepseek-ai/dsh-llm-deepseek` |
| `llm-pi-ai` | `@deepseek-ai/dsh-llm-pi-ai` |
| `llm-retry` | `@deepseek-ai/dsh-llm-retry` |
| `permission` | `@deepseek-ai/dsh-permission-presets` |
| `plan-mode` | `@deepseek-ai/dsh-plan-mode` |
| `pwsh-sandbox` | `@deepseek-ai/dsh-pwsh-sandbox` |
| `repeat-tool-reminder` | `@deepseek-ai/dsh-repeat-tool-reminder` |
| `sandbox` | `@deepseek-ai/dsh-sandbox-local` |
| `sandbox-policy` | `@deepseek-ai/dsh-sandbox-policy` |
| `session` | `@deepseek-ai/dsh-session` |
| `session-checkpoint-policy` | `@deepseek-ai/dsh-session-checkpoint-policy` |
| `session-persistence-jsonl` | `@deepseek-ai/dsh-session-persistence-jsonl` |
| `session-projection` | `@deepseek-ai/dsh-session-projection` |
| `session-query-sqlite` | `@deepseek-ai/dsh-session-query-sqlite` |
| `session-telemetry-otel` | `@deepseek-ai/dsh-session-telemetry-otel` |
| `session-title` | `@deepseek-ai/dsh-session-title` |
| `session-title-llm` | `@deepseek-ai/dsh-session-title-first-prompt-llm` |
| `settings` | `@deepseek-ai/dsh-settings-file` |
| `shell-env` | `@deepseek-ai/dsh-shell-env` |
| `skill` | `@deepseek-ai/dsh-skill` |
| `skill-badge` | `@deepseek-ai/dsh-skill-badge` |
| `skill-filesystem` | `@deepseek-ai/dsh-skill-filesystem` |
| `spill-local` | `@deepseek-ai/dsh-spill-local` |
| `spill-policy` | `@deepseek-ai/dsh-spill-policy` |
| `subagent` | `@deepseek-ai/dsh-subagent` |
| `subagent-fork-in-process` | `@deepseek-ai/dsh-subagent-fork-in-process` |
| `subagent-spawn-in-process` | `@deepseek-ai/dsh-subagent-spawn-in-process` |
| `subprocess` | `@deepseek-ai/dsh-subprocess-local` |
| `system-prompt` | `@deepseek-ai/dsh-system-prompt` |
| `timeout-policy` | `@deepseek-ai/dsh-tool-call-timeout-policy` |
| `timer` | `@deepseek-ai/cordis-plugin-timer` |
| `token-meter` | `@deepseek-ai/dsh-token-meter` |
| `tool-bash` | `@deepseek-ai/dsh-tool-bash` |
| `tool-fs` | `@deepseek-ai/dsh-tool-fs` |
| `tool-fs-search` | `@deepseek-ai/dsh-tool-fs-search` |
| `tool-goal` | `@deepseek-ai/dsh-tool-goal` |
| `tool-jobs` | `@deepseek-ai/dsh-tool-jobs` |
| `tool-pwsh` | `@deepseek-ai/dsh-tool-pwsh` |
| `tool-ralph` | `@deepseek-ai/dsh-tool-ralph` |
| `tool-result-pruner` | `@deepseek-ai/dsh-compaction-tool-result-pruner` |
| `tools` | `@deepseek-ai/dsh-tools` |
| `tool-skill` | `@deepseek-ai/dsh-tool-skill` |
| `tool-str-replace-editor` | `@deepseek-ai/dsh-tool-str-replace-editor` |
| `tool-subagent` | `@deepseek-ai/dsh-tool-subagent` |
| `tool-subagent-control` | `@deepseek-ai/dsh-tool-subagent-control` |
| `tool-subagent-fork` | `@deepseek-ai/dsh-tool-subagent` |
| `tool-subagent-list-agents` | `@deepseek-ai/dsh-tool-subagent-control/list-agents` |
| `tool-subagent-report` | `@deepseek-ai/dsh-tool-subagent-report` |
| `tool-todo` | `@deepseek-ai/dsh-tool-todo` |
| `tool-web` | `@deepseek-ai/dsh-tool-web` |
| `tool-workflow` | `@deepseek-ai/dsh-tool-workflow` |
| `typert` | `@deepseek-ai/dsh-typert-registry` |
| `typert-gateway` | `@deepseek-ai/dsh-api-gateway` |
| `typert-loader` | `@deepseek-ai/dsh-typert-loader` |
| `user-questions` | `@deepseek-ai/dsh-user-questions` |
| `web` | `@deepseek-ai/dsh-web` |
| `web-search-deepseek` | `@deepseek-ai/dsh-web-search-deepseek` |
| `workflow-worker-thread` | `@deepseek-ai/dsh-workflow-worker-thread` |

### bundle/headless

| 组合 id | npm 包 |
|---|---|
| `code-runtime` | `@deepseek-ai/dsh-code-runtime-worker-thread` |
| `headless-runner` | `@deepseek-ai/dsh-headless` |
| `headless-startup` | `@deepseek-ai/dsh-headless/startup` |

### bundle/subagent-claude-code

| 组合 id | npm 包 |
|---|---|
| `subagent-claude-code` | `@deepseek-ai/dsh-subagent-claude-code` |

### bundle/subagent-codex

| 组合 id | npm 包 |
|---|---|
| `subagent-codex` | `@deepseek-ai/dsh-subagent-codex` |

### bundle/web-app

| 组合 id | npm 包 |
|---|---|
| `agent-presets` | `@deepseek-ai/dsh-agent-presets` |
| `api-gateway` | `@deepseek-ai/dsh-host-apiproxy` |
| `api-remotes` | `@deepseek-ai/dsh-api-remotes` |
| `client-hmr` | `@deepseek-ai/dsh-client-hmr` |
| `client-runtime` | `@deepseek-ai/dsh-client-runtime` |
| `code-runtime` | `@deepseek-ai/dsh-code-runtime-worker-thread` |
| `connection` | `@deepseek-ai/dsh-client-connection` |
| `cordis-client-runner` | `@deepseek-ai/dsh-cordis-client-runner` |
| `cordis-host-runner` | `@deepseek-ai/dsh-cordis-host-runner` |
| `directory-picker` | `@deepseek-ai/dsh-host-directory-picker-auto` |
| `file-reference-local` | `@deepseek-ai/dsh-file-reference-local` |
| `locale` | `@deepseek-ai/dsh-client-locale` |
| `message-feedback` | `@deepseek-ai/dsh-message-feedback` |
| `modules` | `@deepseek-ai/dsh-client-modules` |
| `plugin-inventory` | `@deepseek-ai/dsh-host-plugin-inventory` |
| `session-log-download` | `@deepseek-ai/dsh-session-log-export` |
| `session-projection-cache` | `@deepseek-ai/dsh-session-projection-cache` |
| `session-reference` | `@deepseek-ai/dsh-session-reference` |
| `session-stats` | `@deepseek-ai/dsh-session-stats` |
| `storage` | `@deepseek-ai/dsh-storage` |
| `storage-domain` | `@deepseek-ai/dsh-storage-domain` |
| `storage-json` | `@deepseek-ai/dsh-storage-json` |
| `ui-agent-preset` | `@deepseek-ai/dsh-client-ui-agent-preset` |
| `ui-attachment` | `@deepseek-ai/dsh-client-ui-attachment` |
| `ui-brand-official` | `@deepseek-ai/dsh-client-ui-brand-official` |
| `ui-commands` | `@deepseek-ai/dsh-client-ui-commands` |
| `ui-conversation` | `@deepseek-ai/dsh-client-ui-conversation` |
| `ui-cordis` | `@deepseek-ai/dsh-client-ui-cordis` |
| `ui-deliverables` | `@deepseek-ai/dsh-client-ui-deliverables` |
| `ui-goal` | `@deepseek-ai/dsh-client-ui-goal` |
| `ui-input-trigger` | `@deepseek-ai/dsh-client-ui-input-trigger` |
| `ui-jobs` | `@deepseek-ai/dsh-client-ui-jobs` |
| `ui-layout` | `@deepseek-ai/dsh-client-ui-layout` |
| `ui-message-feedback` | `@deepseek-ai/dsh-client-ui-message-feedback` |
| `ui-model-selection` | `@deepseek-ai/dsh-client-ui-model-selection` |
| `ui-permission` | `@deepseek-ai/dsh-client-ui-permission-presets` |
| `ui-plan` | `@deepseek-ai/dsh-client-ui-plan` |
| `ui-reference` | `@deepseek-ai/dsh-client-ui-reference` |
| `ui-renderer` | `@deepseek-ai/dsh-client-ui-renderer` |
| `ui-settings` | `@deepseek-ai/dsh-client-ui-settings` |
| `ui-settings-general` | `@deepseek-ai/dsh-client-ui-settings-general` |
| `ui-settings-models` | `@deepseek-ai/dsh-client-ui-settings-models` |
| `ui-settings-plugin-inventory` | `@deepseek-ai/dsh-client-ui-settings-plugin-inventory` |
| `ui-settings-plugins` | `@deepseek-ai/dsh-client-ui-settings-plugins` |
| `ui-sidebar` | `@deepseek-ai/dsh-client-ui-sidebar` |
| `ui-skill` | `@deepseek-ai/dsh-client-ui-skill` |
| `ui-subagent` | `@deepseek-ai/dsh-client-ui-subagent` |
| `ui-theme` | `@deepseek-ai/dsh-client-ui-theme` |
| `ui-tool` | `@deepseek-ai/dsh-client-ui-tool` |
| `ui-trajectory` | `@deepseek-ai/dsh-client-ui-trajectory` |
| `ui-user-questions` | `@deepseek-ai/dsh-client-ui-user-questions` |
| `ui-workflow-run` | `@deepseek-ai/dsh-client-ui-workflow-run` |
| `ui-workspace` | `@deepseek-ai/dsh-client-ui-workspace` |
| `web-runtime` | `@deepseek-ai/dsh-web-app` |
| `webserver` | `@deepseek-ai/dsh-host-webserver` |
| `web-startup` | `@deepseek-ai/dsh-web-app/startup` |
| `workspace` | `@deepseek-ai/dsh-workspace` |

