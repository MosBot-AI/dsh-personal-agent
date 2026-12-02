# Changelog

[简体中文](CHANGELOG-zh.md)

Notable changes are recorded here using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Future releases follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Refresh a selected task that came from an earlier page through a new single-task read, so its detail and controls no longer stay frozen while the session keeps polling.
- Keep an open memory draft when listing or inspecting memories, delay the mobile listener's unavailable state until the first read settles, wrap long skill templates and device labels in narrow panels, and report a routine whose target task left its wait state instead of silently not saving.
- Keep management panels mounted across a post-mutation refresh so a pairing code, prepared draft or loaded rule list is not discarded, and stop clearing loaded proactive rules when the panel becomes read-only.
- Validate snapshot task, project, session and approval entries so a malformed snapshot shows the unreadable state instead of crashing a panel.
- Settle an interrupted submission as unknown when the panel unmounts, and stop treating an artifact preview read as an interrupted submission.
- Discard previewed artifact bytes once the artifact version changes, matching the download fence.
- Retry a stalled headless Chrome startup twice on a fresh disposable profile before failing the mobile flow, so a loaded CI runner does not decide the result.
- Keep the bundle inert until a profile configures its inbox, so launchers and test probes that mount the inbox themselves keep ownership of its route.
- Distinguish a pending or unreadable snapshot from genuinely empty work in the Today panel, and label the results list as covering candidates as well as verified results.
- Recover mobile pairing after an interrupted response by checking the browser's current session and allowing a new code when needed.
- Keep assigned mobile approvals visible and refreshable when their tasks fall outside the recent inbox work list.
- Find local document candidates for natural questions in English, Chinese, and mixed language when keyword search returns no results.
- Recover completed ComfyUI renders when unrelated jobs make the provider queue response too large.
- Reconnect the mobile work view when the event stream silently stalls and restore tasks and approvals through fresh authenticated reads.
- Retry verification of completed ComfyUI output after local temporary storage fills up or reaches its quota, retaining the original render and media lease.
- Count Unicode code points in shared task cursor queries so clients receive the pagination restart error for undecodable cursors within the contract limit.

- Confirm prerequisite completion in GitHub Project before promoting dependent tasks to Ready.
- Recover mobile CI from a stalled Chrome handshake with one isolated browser restart.
- Distinguish Chrome startup, DevTools command, and process failures in mobile CI diagnostics.

- Keep mobile tasks and approvals updating on slow connections and after the live event stream reconnects.

- Separate native schedule tamper-recovery fixture timing from real overdue-wakeup recovery, preserving strict uncertainty and no-delivery checks on slower hosts.
- Reject startup of the resident Web profile when the local inbox cannot activate.

- Restore mobile approval controls after an unconfirmed submission and keep responses from retired sessions from interrupting a new pairing.

- Start leased Chromium tasks from a clean tarball installation by sharing the pinned DSH host's MCP and scope packages.
- Retry interrupted media output downloads without rerendering, and preserve GPU exclusion for persisted media jobs even when media configuration is disabled.
- Remove unavailable Today panels when the local Inbox refreshes into restore-only mode.
- Refuse to publish a GitHub test draft when its approved head already exists, including at the same commit.

- Improve local knowledge keyword ranking with stronger document-body matches and priority for exact filenames and relative paths.
- Preserve refreshed local knowledge revisions when concurrent searches discard stale results.

### Added

- Preview text, Markdown, and JSON artifact content in the Today panel before downloading or accepting it.
- Filter Today tasks by outcome or project, and offer a first-project action when no project exists yet.
- Report pending, confirmed, refused, and unknown submission outcomes beside the approval or task action they answer.
- Page earlier inbox tasks from the Today panel with an exclusive cursor instead of stopping at the recent list.
- Label each Today row with its project and keep keyboard focus on the newest loaded row after the final page.
- Return from a task detail to its list row, restoring keyboard focus to that row.
- Preselect the only available project and conversation when opening a new task.
- Give the plugin a Personal Agent title, description and icon in the plugin inventory, in English and Chinese.
- Stop polling the inbox while the Today panel is hidden or switched behind another panel, and refresh once it becomes visible again.
- Add a standalone Vue client demo for shared task pagination and the existing DSH mobile APIs.
- Allow owners to opt in to a local semantic ranker for natural-language knowledge search with revision-checked source excerpts.
- Prepare a dedicated packaged alpha profile and record opt-in owner trial observations and incidents locally.
- Let paired mobile devices browse tasks beyond the recent snapshot with authenticated pagination, one page at a time.
- Add authenticated live shared-task pagination with scope- and device-bound cursors that expire on restart and title previews for long outcomes. Other shared domains remain unavailable.

- Add authenticated shared-client API discovery with pinned Hermes/DSH contract fixtures, explicit unavailable task-list errors, and non-terminal cancellation/reconciliation projections.

- Configure explicit Linux XDG targets separately from macOS grants. Today lists them as unavailable and rejects launch before allocating a desktop lease or Worker.

- Add opt-in mobile task updates and exact approval review with local pairing, device revocation and explicit per-review handoff. The view clears private content when hidden and authenticates again when it becomes visible.
- Add the pinned TypeScript and pnpm workspace and a native bundle that loads through the named `dshpa` profile.
- Add a native DSH agent and session adapter, with real-host contract checks and compatibility evidence for control, persistence, and scheduling.
- Define durable work records, validate owner commands and worker reports, and add deterministic task transitions with version and attempt-generation checks.
- Add a versioned SQLite work store with single-writer locking, atomic command and intent commits, and corruption quarantine.
- Add trusted identity bindings, exact-action review and one-use dispatch claims, and a tool-free private worker runtime.
- Add bounded native Workers with durable input cursors, scoped reports, foreground controls, and verified teardown.
- Seal immutable artifact revisions, commit scoped verification and delivery intents together, and track provider delivery evidence.
- Add a local DSH Web inbox for project work, Worker controls, exact approval, and reviewable results alongside native conversations.
- Journal native inputs and recover exact claims after restart, with generation-fenced cancellation and reconciliation-only backup restore.
- Route authenticated source events through versioned subscriptions and a bounded assessment queue while keeping owner controls responsive.
- Add opt-in checkpoints before native compaction and pruning, scoped reference recall and search, durable context exclusions, and sectioned Worker input budgets.
- Add explicit personal memory controls, an independent SQLite provider with snapshot import and export, and core exclusions that protect corrected or forgotten facts from stale provider data.
- Add versioned goal plans, owner-reviewed Worker drafts, durable task prerequisites and on-demand weekly review.
- Add read-only local knowledge search over configured roots, with bounded incremental indexing and revision-checked source pages.
- Add an owner-bound GitHub read connector with scoped pagination, rate-limit backoff and an optional capability-pinned MCP transport.
- Add exact approval and read-only reconciliation for draft pull requests in an explicitly configured test repository.
- Reserve and reconcile model costs before dispatch, enforce compute limits and a separate heavy GPU queue, and expose scoped usage and attention decisions in the local inbox.
- Reconcile native schedule wakes with versioned routine intent and show deduplicated local reminders and scoped task wakes in the inbox.
- Add opt-in goal-bound proactive rules with replay, owner-reviewed staging, private briefs and granted local notices.
- Add project-scoped Markdown skills with accepted examples, held-out evaluation, explicit version approval and rollback.
- Add opt-in macOS accessibility workflows with exact application leases, owner takeover and explicit continuation in Today.
- Add an optional isolated Chrome provider with explicit browser profile and tab leases, with a network allowlist bound to each task before browser launch.
- Operate a single resident profile with local readiness, diagnostic watchdogs, warm schedule recovery, online backup retention, and metadata audit export.
- Add versioned capability plugin contracts, a lifecycle registry, policy-wrapped consumers, and independently loadable memory and mock media examples.
- Add versioned model-routing contracts and a native DSH boundary for pinned, budget-gated inference attempts.
- Add deterministic task difficulty routing with configured pools, bounded semantic estimation and verified quality escalation.
- Add Core-owned shared inference quotas, bounded fallback, durable resource waits and cold fee recovery.
- Add opt-in durable image and video jobs with a loopback ComfyUI provider, restart reconciliation and verified output metadata. A missing file from a completed render fails the job and releases the media lease.
- Map 43 implementation tasks into GitHub Project and English Issues with native dependencies, reporting protocol, live readiness and acceptance-gated Actions reconciliation.

- Specify configurable model routing with difficulty-based model/effort selection, quota-aware fallbacks, an optional LiteLLM adapter and implementation/evaluation tasks.

- Product research and source audits informing the dshpa architecture, with separate English and Chinese documentation.
- Implementation specifications for resident desktop operation, VNC viewing/takeover, media creation, secure credential intake and replaceable capability plugins. These capabilities remain planned.
- A machine-readable backlog of 43 implementation tasks, 25 acceptance scenarios and a plan validator for dependencies, references and document links.
- Bilingual repository README entry points and English-only agent instructions covering documentation, commits, changelogs and project collaboration.
- Cross-platform ignore rules for operating-system files, editors, Node/package-manager and Vite output, tests, Python caches and local secrets/runtime data.

### Changed

- Set the bundle's minimum declared DSH version to `0.2.2-rc.1`; newer runtime compatibility still requires verification.
- Place the selected task detail ahead of management modules and show its title first in the Today workflow.
- Align the native Today panel with DSH theme colors, typography, and controls, and adapt its columns to the space left by the host sidebars.
- Make isolated Linux mobile browser checks independent of the desktop keyring and cover pairing, device and approval expiry plus review recall.

- Add WorkStore migration support for scoped mobile device credentials. Restoring an older backup clears mobile pairing codes and credentials.
- Refine the existing DSH-native plan into dependency-driven release stages, keeping local operation central and defining explicit plugin migration and recovery requirements.
- Upgrade the work database to schema 16 for media jobs after the mobile v14/v15 migrations. Preserve source-version backups, support the original media-only v14 without losing jobs or leases, and use the matching pre-upgrade backup to return to an older build.

### Fixed

- Prompt owners to revalidate missing or invalid model credentials and signed-out DeepSeek accounts before resuming a Worker.
- Honor media cancellation before and during output collection, preserve it across restart, and fence late collector results while retaining the lease until physical work settles.
- Build byte-identical Web client bundles across checkout locations by omitting generated source-path debug comments.

[Unreleased]: https://github.com/MosBot-AI/dsh-personal-agent/commits/main
