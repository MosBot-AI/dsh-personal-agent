import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import type { InboxArtifact, InboxPort, InboxRequest, InboxResponse, InboxSnapshot, InboxTask } from '../inbox/protocol.js'
import type { MessageKey, Translate } from './copy.js'
import { DesktopActivityCard, DesktopLaunch } from './desktop.js'
import { ApprovalCard, requestId, TaskDetail, TaskStatus } from './task.js'
import type { MutationOutcome, MutationOutcomeState } from './task.js'
import { Usage } from './usage.js'
import { MobileDevices } from './mobile-devices.js'
import { Reminders, Routines } from './routines.js'
import { PersonalMemory } from './memory.js'
import { LocalKnowledge } from './knowledge.js'
import { GitHubRead } from './github-read.js'
import { Suggestions } from './suggestions.js'
import { ReviewedSkills } from './skills.js'
import { GitHubDraft } from './github-draft.js'
import { Projects, TaskPlanning } from './projects.js'

type Updated = Extract<InboxResponse, { kind: 'updated' }>
type ArtifactContent = Extract<InboxResponse, { kind: 'artifact' }>['artifact']
export type ConnectionSnapshot = `${'connected' | 'connecting' | 'disconnected'}:${number}`

export interface InboxConnection {
  getSnapshot(): ConnectionSnapshot
  subscribe(listener: () => void): () => void
}

export interface InboxMemory {
  form?: 'project' | 'task'
  taskId?: string
  project: { title: string; purpose: string }
  task: { projectId: string; sessionId: string; outcome: string }
  readonly redirect: Map<string, string>
  readonly answer: Map<string, string>
  readonly requests: Map<string, { signature: string; id: string }>
  readonly outcomes: Map<string, MutationOutcome>
  notice?: MessageKey
}


export function createInboxMemory(): InboxMemory {
  return {
    project: { title: '', purpose: '' },
    task: { projectId: '', sessionId: '', outcome: '' },
    redirect: new Map(),
    answer: new Map(),
    requests: new Map(),
    outcomes: new Map(),
  }
}

interface InboxProps {
  readonly t: Translate
  readonly port: InboxPort
  readonly connection: InboxConnection
  readonly openSession: (id: string, signal: AbortSignal) => Promise<boolean>
  readonly memory?: InboxMemory
  readonly saveArtifact?: (artifact: ArtifactContent) => void
}

const refreshIntervalMs = 3_000
const initialConnection = () => 'connecting:0' as const

function noticeFor(code: string): MessageKey {
  switch (code) {
    case 'permission_denied': return 'notice.denied'
    case 'not_found': return 'notice.notFound'
    case 'version_conflict':
    case 'stale_attempt':
    case 'stale_lease':
    case 'action_changed': return 'notice.conflict'
    case 'capacity': return 'notice.capacity'
    case 'resource_busy': return 'desktop.busy'
    case 'budget_exceeded':
    case 'context_budget_exceeded':
    case 'context_budget_unavailable':
    case 'invalid_context_budget':
    case 'price_unknown':
    case 'pricing_unavailable': return 'notice.budget'
    case 'condition_unmet': return 'notice.waitCondition'
    case 'recovery_required': return 'notice.recovery'
    case 'outcome_uncertain':
    case 'host_unavailable': return 'notice.unknown'
    default: return 'notice.failed'
  }
}

/** Preserve an exact submission identity if the acknowledgment is lost. */
function retainRequest(memory: InboxMemory, key: string, request: InboxRequest): InboxRequest {
  if ('commandId' in request) {
    const signature = JSON.stringify({ ...request, commandId: undefined })
    const prior = memory.requests.get(key)
    const id = prior?.signature === signature ? prior.id : request.commandId
    memory.requests.set(key, { signature, id })
    return { ...request, commandId: id }
  }
  if (request.type === 'start' || request.type === 'redirect' || request.type === 'answer') {
    const signature = JSON.stringify({ ...request, cursor: undefined, expectedVersion: undefined })
    const prior = memory.requests.get(key)
    const id = prior?.signature === signature ? prior.id : request.cursor
    memory.requests.set(key, { signature, id })
    return { ...request, cursor: id }
  }
  return request
}

function downloadArtifact(artifact: ArtifactContent): void {
  const extension = artifact.mediaType === 'application/json' ? 'json'
    : artifact.mediaType === 'text/markdown' ? 'md' : 'txt'
  const name = artifact.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'artifact'
  const url = URL.createObjectURL(new Blob([artifact.text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}-v${artifact.version}.${extension}`
  link.hidden = true
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

interface CreateProps {
  readonly memory: InboxMemory
  readonly snapshot?: InboxSnapshot
  readonly t: Translate
  readonly writable: boolean
  readonly busy: boolean
  readonly changed: () => void
  readonly createProject: (event: FormEvent<HTMLFormElement>) => void
  readonly createTask: (event: FormEvent<HTMLFormElement>) => void
}

function CreateForm({ memory, snapshot, t, writable, busy, changed, createProject, createTask }: CreateProps) {
  const label = useId()
  if (memory.form === undefined) return null
  const disabled = !writable || busy
  if (memory.form === 'project') return <form className="dshpa-form dshpa-card" aria-labelledby={label} onSubmit={createProject}>
    <h3 id={label}>{t('action.newProject')}</h3>
    <label>{t('form.projectTitle')}
      <input required maxLength={160} value={memory.project.title} onChange={event => {
        memory.project.title = event.currentTarget.value
        changed()
      }} />
    </label>
    <label>{t('form.projectPurpose')}
      <textarea required rows={2} maxLength={4000} value={memory.project.purpose} onChange={event => {
        memory.project.purpose = event.currentTarget.value
        changed()
      }} />
    </label>
    <button className="dshpa-primary" disabled={disabled || !memory.project.title.trim() || !memory.project.purpose.trim()}>
      {t('form.createProject')}
    </button>
  </form>
  const projects = snapshot?.projects ?? []
  const sessions = snapshot?.sessions ?? []
  const projectAvailable = projects.some(project => project.id === memory.task.projectId)
  const sessionAvailable = sessions.some(session => session.id === memory.task.sessionId)
  return <form className="dshpa-form dshpa-card" aria-labelledby={label} onSubmit={createTask}>
    <h3 id={label}>{t('action.newTask')}</h3>
    <label>{t('form.project')}
      <select required value={projectAvailable ? memory.task.projectId : ''} onChange={event => {
        memory.task.projectId = event.currentTarget.value
        changed()
      }}>
        <option value="">{t('form.chooseProject')}</option>
        {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
      </select>
    </label>
    <label>{t('form.conversation')}
      <select required value={sessionAvailable ? memory.task.sessionId : ''} onChange={event => {
        memory.task.sessionId = event.currentTarget.value
        changed()
      }}>
        <option value="">{t('form.chooseConversation')}</option>
        {sessions.map(session => <option key={session.id} value={session.id}>{session.label}</option>)}
      </select>
    </label>
    {!projects.length && <p className="dshpa-muted">{t('form.noProject')}</p>}
    {!sessions.length && <p className="dshpa-muted">{t('form.noConversation')}</p>}
    <label>{t('form.taskOutcome')}
      <textarea required rows={3} maxLength={4000} value={memory.task.outcome} onChange={event => {
        memory.task.outcome = event.currentTarget.value
        changed()
      }} />
    </label>
    <button className="dshpa-primary" disabled={disabled || !projectAvailable || !sessionAvailable || !memory.task.outcome.trim()}>
      {t('form.createTask')}
    </button>
  </form>
}

function TaskRow({ task, project, selected, t, choose }:
  { task: InboxTask; project?: string; selected: boolean; t: Translate; choose: () => void }) {
  return <li><button type="button" className="dshpa-task-row" data-task-id={task.id}
    aria-current={selected ? 'true' : undefined} onClick={choose}>
    <span>{task.outcome}</span>
    {project && <small className="dshpa-muted">{project}</small>}
    <TaskStatus task={task} t={t} />
  </button></li>
}

export function Inbox({ t, port, connection, openSession, memory: suppliedMemory, saveArtifact = downloadArtifact }: InboxProps) {
  const [memory] = useState(() => suppliedMemory ?? createInboxMemory())
  const [, render] = useState(0)
  const changed = () => render(revision => revision + 1)
  const connectionKey = useSyncExternalStore(connection.subscribe, connection.getSnapshot, initialConnection)
  const connected = connectionKey.startsWith('connected:')
  const [snapshot, setSnapshot] = useState<InboxSnapshot>()
  const [filter, setFilter] = useState('')
  const [extraTasks, setExtraTasks] = useState<readonly InboxTask[]>([])
  const [nextCursor, setNextCursor] = useState<string>()
  const [loadingMore, setLoadingMore] = useState(false)
  const focusAfterLoad = useRef<string>()
  const inspected = useRef<{ id: string; snapshot: InboxSnapshot }>()
  const panelRef = useRef<HTMLDivElement>(null)
  const panelVisible = useRef(true)
  const [loadedKey, setLoadedKey] = useState<ConnectionSnapshot>()
  const [loading, setLoading] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const previousConnection = useRef(connectionKey)
  const read = useRef<AbortController>()
  const mutations = useRef(new Map<string, AbortController>())
  const navigation = useRef<AbortController>()
  const mounted = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusDetail = useRef(false)
  // `writable` admits new actions; panels stay mounted on the snapshot itself.
  const writable = connected && loadedKey === connectionKey && snapshot !== undefined && !verifying
  const outcomeFor = (key: string, version?: number): MutationOutcomeState | undefined => {
    const record = memory.outcomes.get(key)
    if (!record) return undefined
    if (record.version !== undefined && version !== undefined && record.version !== version) return undefined
    return record.state
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      read.current?.abort()
      read.current = undefined
      navigation.current?.abort()
      for (const [key, controller] of mutations.current) {
        controller.abort()
        // A preview is a read; unmounting it is not an interrupted submission.
        if (key.startsWith('artifact:') || key.startsWith('preview:')) continue
        memory.notice = 'notice.unknown'
        const outcome = memory.outcomes.get(key)
        if (outcome?.state === 'pending') memory.outcomes.set(key, { ...outcome, state: 'unknown' })
      }
      mutations.current.clear()
    }
  }, [memory])

  const refresh = useCallback(async (background = false) => {
    const key = connection.getSnapshot()
    // A hidden window or a panel switched away keeps its snapshot and stops polling.
    if (background && typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (background && !panelVisible.current) return
    if (!key.startsWith('connected:') || !mounted.current || (background && read.current)) return
    read.current?.abort()
    const controller = new AbortController()
    read.current = controller
    if (!background) setLoading(true)
    try {
      const result = await port({ type: 'snapshot' }, controller.signal)
      if (controller.signal.aborted || !mounted.current || connection.getSnapshot() !== key) return
      if (!result.ok || result.kind !== 'snapshot') throw new Error('Snapshot unavailable')
      setSnapshot(result.snapshot)
      // Keep appended pages across polling refreshes; clear them only when the
      // first page reports no further pages or the connection changed.
      if (result.snapshot.tasksCursor === undefined) {
        setExtraTasks([])
        setNextCursor(undefined)
      } else {
        setNextCursor(cursor => cursor ?? result.snapshot.tasksCursor)
      }
      setLoadedKey(key)
    } catch {
      if (!controller.signal.aborted && mounted.current) setLoadedKey(undefined)
    } finally {
      if (read.current === controller) {
        read.current = undefined
        if (mounted.current) setLoading(false)
      }
    }
  }, [connection, port])

  useEffect(() => {
    const changedGeneration = previousConnection.current !== connectionKey
    previousConnection.current = connectionKey
    if (!connected || changedGeneration) {
      read.current?.abort()
      read.current = undefined
      setLoading(false)
      setExtraTasks([])
      setNextCursor(undefined)
      let interrupted = false
      for (const [key, controller] of mutations.current) {
        controller.abort()
        if (!key.startsWith('artifact:') && !key.startsWith('preview:')) interrupted = true
      }
      mutations.current.clear()
      if (interrupted) {
        memory.notice = 'notice.unknown'
        render(revision => revision + 1)
      }
    }
    if (!connected) return
    void refresh()
    const timer = setInterval(() => { void refresh(true) }, refreshIntervalMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [connected, connectionKey, memory, refresh])

  useEffect(() => {
    const id = focusAfterLoad.current
    if (!id) return
    focusAfterLoad.current = undefined
    ;[...document.querySelectorAll<HTMLButtonElement>('.dshpa-task-row')]
      .find(row => row.dataset.taskId === id)?.focus()
  })

  useEffect(() => {
    const id = memory.taskId
    if (!id || snapshot === undefined || snapshot.tasks.some(task => task.id === id)) return
    if (!extraTasks.some(task => task.id === id)) return
    const previous = inspected.current
    if (previous?.id === id && previous.snapshot === snapshot) return
    inspected.current = { id, snapshot }
    void refreshSelected(id)
  }, [snapshot, memory.taskId, extraTasks])

  useEffect(() => {
    const root = panelRef.current
    if (!root || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      const entry = entries.at(-1)
      if (!entry) return
      const wasVisible = panelVisible.current
      panelVisible.current = entry.isIntersecting
      if (entry.isIntersecting && !wasVisible) void refresh(true)
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [refresh])

  const task = snapshot?.tasks.find(task => task.id === memory.taskId)
    ?? extraTasks.find(task => task.id === memory.taskId)
  useEffect(() => {
    if (focusDetail.current && task) {
      focusDetail.current = false
      heading.current?.focus()
    }
  }, [task])

  async function refreshSelected(id: string) {
    if (!connected || connection.getSnapshot() !== connectionKey) return
    const key = connection.getSnapshot()
    try {
      const result = await port({ type: 'task_inspect', taskId: id })
      if (!mounted.current || connection.getSnapshot() !== key) return
      if (!result.ok || result.kind !== 'task' || result.task.id !== id) return
      setExtraTasks(previous => previous.map(item => item.id === id ? result.task : item))
    } catch {
      // The next refresh retries; a stale row stays visible until then.
    }
  }

  function chooseTask(id: string) {
    memory.taskId = id
    if (task?.id === id) heading.current?.focus()
    else focusDetail.current = true
    changed()
  }

  async function loadMore() {
    if (!nextCursor || loadingMore || !connected || connection.getSnapshot() !== connectionKey) return
    const cursor = nextCursor
    setLoadingMore(true)
    changed()
    try {
      const result = await port({ type: 'tasks_page', cursor })
      if (connection.getSnapshot() !== connectionKey || !mounted.current) return
      if (!result.ok || result.kind !== 'tasks_page') {
        memory.notice = result.ok ? 'notice.unknown' : noticeFor(result.code)
        return
      }
      setExtraTasks(previous => [...previous, ...result.tasks].filter(
        (task, index, tasks) => tasks.findIndex(candidate => candidate.id === task.id) === index))
      setNextCursor(result.nextCursor)
      // The control disappears on the last page; keep keyboard focus on the newest loaded row.
      if (result.nextCursor === undefined) focusAfterLoad.current = result.tasks.at(-1)?.id
    } catch {
      if (mounted.current) memory.notice = 'notice.unknown'
    } finally {
      if (mounted.current) {
        setLoadingMore(false)
        changed()
      }
    }
  }

  async function mutate(key: string, raw: InboxRequest, acknowledged?: (result: Updated) => void) {
    if (!writable || connection.getSnapshot() !== connectionKey || mutations.current.has(key)) return
    const identityKey = `${key}:${raw.type}`
    const request = retainRequest(memory, identityKey, raw)
    const controller = new AbortController()
    mutations.current.set(key, controller)
    const version = 'expectedVersion' in raw && typeof raw.expectedVersion === 'number' ? raw.expectedVersion : undefined
    memory.outcomes.set(key, { version, state: 'pending' })
    memory.notice = undefined
    changed()
    try {
      const result = await port(request, controller.signal)
      if (controller.signal.aborted || !mounted.current) {
        // An interrupted request has no confirmed outcome; never leave it pending.
        if (mounted.current) {
          memory.outcomes.set(key, { version, state: 'unknown' })
          changed()
        }
        return
      }
      if (!result.ok) {
        memory.notice = noticeFor(result.code)
        memory.outcomes.set(key, { version, state: 'failed' })
      } else {
        if (result.kind !== 'updated') throw new Error('Invalid mutation acknowledgment')
        memory.requests.delete(identityKey)
        memory.notice = 'notice.updated'
        memory.outcomes.set(key, { version, state: 'confirmed' })
        acknowledged?.(result)
      }
    } catch {
      if (mounted.current) {
        if (!controller.signal.aborted) memory.notice = 'notice.unknown'
        memory.outcomes.set(key, { version, state: 'unknown' })
        changed()
      }
    } finally {
      if (mutations.current.get(key) === controller) {
        mutations.current.delete(key)
        if (mounted.current) {
          setVerifying(true)
          changed()
          void refresh().finally(() => {
            if (!mounted.current) return
            setVerifying(false)
            changed()
          })
        }
      }
    }
  }

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft = { ...memory.project }
    if (!draft.title.trim() || !draft.purpose.trim()) return
    void mutate('project:create', { type: 'create_project', commandId: requestId(), ...draft }, result => {
      if (memory.project.title === draft.title && memory.project.purpose === draft.purpose) {
        memory.project = { title: '', purpose: '' }
        if (memory.form === 'project') memory.form = undefined
      }
      if (!memory.task.projectId && result.projectId) memory.task.projectId = result.projectId
    })
  }

  function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft = { ...memory.task }
    if (!draft.outcome.trim() || !snapshot?.projects.some(project => project.id === draft.projectId)
      || !snapshot.sessions.some(session => session.id === draft.sessionId)) return
    void mutate('task:create', { type: 'create_task', commandId: requestId(), ...draft }, result => {
      if (memory.task.outcome === draft.outcome && memory.task.projectId === draft.projectId && memory.task.sessionId === draft.sessionId) {
        memory.task.outcome = ''
        if (memory.form === 'task') memory.form = undefined
      }
      if (result.taskId) chooseTask(result.taskId)
    })
  }

  function submitTask(request: InboxRequest) {
    if (!('taskId' in request)) return
    void mutate(`task:${request.taskId}`, request, () => {
      if (request.type === 'redirect' && memory.redirect.get(request.taskId) === request.text) memory.redirect.delete(request.taskId)
      if (request.type === 'answer' && memory.answer.get(request.taskId) === request.text) memory.answer.delete(request.taskId)
    })
  }

  async function open(id: string) {
    if (!writable || !snapshot?.sessions.some(session => session.id === id)) return
    navigation.current?.abort()
    const controller = new AbortController()
    navigation.current = controller
    try {
      if (await openSession(id, controller.signal) || controller.signal.aborted) return
    } catch {
      if (controller.signal.aborted) return
    }
    if (!mounted.current) return
    memory.notice = 'notice.sessionUnavailable'
    changed()
  }

  async function readArtifact(taskId: string, artifact: InboxArtifact): Promise<string | undefined> {
    const key = `preview:${artifact.id}`
    if (!writable || connection.getSnapshot() !== connectionKey || mutations.current.has(key)) return undefined
    const controller = new AbortController()
    mutations.current.set(key, controller)
    changed()
    try {
      const result = await port({ type: 'artifact', taskId, artifactId: artifact.id }, controller.signal)
      if (controller.signal.aborted || !mounted.current) return undefined
      if (!result.ok || result.kind !== 'artifact' || result.artifact.id !== artifact.id
        || result.artifact.version !== artifact.version || typeof result.artifact.text !== 'string') return undefined
      return result.artifact.text
    } catch {
      return undefined
    } finally {
      if (mutations.current.get(key) === controller) {
        mutations.current.delete(key)
        if (mounted.current) changed()
      }
    }
  }

  async function download(taskId: string, artifact: InboxArtifact) {
    const key = `artifact:${artifact.id}`
    if (!writable || connection.getSnapshot() !== connectionKey || mutations.current.has(key)) return
    const controller = new AbortController()
    mutations.current.set(key, controller)
    changed()
    try {
      const result = await port({ type: 'artifact', taskId, artifactId: artifact.id }, controller.signal)
      if (controller.signal.aborted || !mounted.current) return
      if (!result.ok || result.kind !== 'artifact' || result.artifact.id !== artifact.id
        || result.artifact.version !== artifact.version || result.artifact.mediaType !== artifact.mediaType
        || typeof result.artifact.text !== 'string') throw new Error('Artifact unavailable')
      saveArtifact(result.artifact)
    } catch {
      if (!controller.signal.aborted && mounted.current) memory.notice = 'notice.downloadFailed'
    } finally {
      if (mutations.current.get(key) === controller) {
        mutations.current.delete(key)
        if (mounted.current) changed()
      }
    }
  }

  const questions = snapshot?.tasks.filter(task => task.status === 'waiting_input' && task.wait?.reason === 'input') ?? []
  const approvals = snapshot?.approvals ?? []
  const attentionIds = new Set([...questions.map(task => task.id), ...approvals.map(approval => approval.taskId)])
  const hasResult = (task: InboxTask) => task.verifiedAt !== undefined || task.artifacts.length > 0
  const allTasks = [...(snapshot?.tasks ?? []), ...extraTasks].filter(
    (task, index, tasks) => tasks.findIndex(candidate => candidate.id === task.id) === index)
  const results = allTasks.filter(hasResult)
  const routine = allTasks.filter(task => !attentionIds.has(task.id) && !hasResult(task))
  const query = filter.trim().toLocaleLowerCase()
  const projectOf = (task: InboxTask) => snapshot?.projects.find(project => project.id === task.projectId)?.title ?? ''
  const matches = (task: InboxTask) => !query
    || task.outcome.toLocaleLowerCase().includes(query) || projectOf(task).toLocaleLowerCase().includes(query)
  const shownResults = results.filter(matches)
  const shownRoutine = routine.filter(matches)
  const noProjects = snapshot !== undefined && snapshot.projects.length === 0
  const taskRows = (items: readonly InboxTask[]) => <ul className="dshpa-task-list">{items.map(item =>
    <TaskRow key={item.id} task={item} project={snapshot?.projects.find(entry => entry.id === item.projectId)?.title}
      selected={task?.id === item.id} t={t} choose={() => chooseTask(item.id)} />
  )}</ul>
  const connectionLabel = writable ? 'connection.ready'
    : connectionKey.startsWith('disconnected:') ? 'connection.disconnected'
      : !connected ? 'connection.connecting' : loading ? 'connection.loading' : 'connection.unknown'
  const ready = snapshot !== undefined
  // A failed read leaves no snapshot and stops loading, so it must not claim to still load.
  const placeholderLabel = !connected
    ? (connectionKey.startsWith('disconnected:') ? 'connection.disconnected' : 'connection.connecting')
    : loading ? 'today.loading' : 'today.unavailable'
  const placeholder = <p className="dshpa-muted" role="status">{t(placeholderLabel)}</p>

  return <div className="dshpa-inbox" ref={panelRef} aria-label={t('app.title')}>
    <header className="dshpa-header">
      <div>
        <p className="dshpa-kicker">{t('app.eyebrow')}</p>
        <h1>{t('app.title')}</h1>
        <p className="dshpa-muted">{t('app.subtitle')}</p>
      </div>
      <div className="dshpa-header-actions">
        <span className="dshpa-connection" data-ready={writable} role="status">{t(connectionLabel)}</span>
        <button type="button" onClick={() => { void refresh() }} disabled={!connected || loading}>{t('action.refresh')}</button>
      </div>
    </header>
    {!writable && snapshot && <p className="dshpa-banner">{t('connection.stale')}</p>}
    {snapshot?.recoveryMode && <p className="dshpa-banner" role="status">
      {t(snapshot.recoveryMode === 'restore' ? 'notice.restore' : 'notice.recovery')}
    </p>}
    {snapshot?.desktopActivities?.map(activity => <DesktopActivityCard key={activity.leaseId} activity={activity} t={t}
      disabled={!writable || Boolean(snapshot.recoveryMode) || mutations.current.has(`desktop-control:${activity.leaseId}`)}
      submit={request => { void mutate(`desktop-control:${activity.leaseId}`, request) }} viewTask={chooseTask} />)}
    {memory.notice && <p className="dshpa-banner" role="status">{t(memory.notice)}</p>}
    {!ready && <div className="dshpa-columns dshpa-pending">{placeholder}</div>}
    <div className="dshpa-columns">
      <section className="dshpa-today">
        {ready && snapshot && snapshot.projects.length > 0 && <input className="dshpa-filter" type="search" value={filter}
          aria-label={t('today.filter')} placeholder={t('today.filterPlaceholder')}
          onChange={event => setFilter(event.currentTarget.value)} />}
        {noProjects && <article className="dshpa-card">
          <h3>{t('today.getStarted')}</h3>
          <p className="dshpa-muted">{t('today.getStartedBody')}</p>
          <div className="dshpa-actions">
            <button type="button" onClick={() => { memory.form = 'project'; changed() }}>{t('action.newProject')}</button>
          </div>
        </article>}
        <section className="dshpa-section" aria-labelledby="dshpa-attention">
          <h2 id="dshpa-attention">{t('today.attention')} {ready && <span>{approvals.length + questions.length}</span>}</h2>
          {approvals.map(approval => <ApprovalCard key={approval.id} approval={approval} t={t}
            outcome={outcomeFor(`approval:${approval.id}`, approval.version)} reviewers={snapshot?.mobileReviewers}
            task={snapshot?.tasks.find(task => task.id === approval.taskId)}
            disabled={!writable || Boolean(snapshot?.recoveryMode) || mutations.current.has(`approval:${approval.id}`)}
            submit={request => { void mutate(`approval:${approval.id}`, request) }} viewTask={chooseTask} />)}
          {questions.map(question => <article className="dshpa-card dshpa-attention" key={question.id}>
            <h3>{t('today.question')}</h3>
            <p className="dshpa-summary">{question.outcome}</p>
            <p>{question.wait?.prompt}</p>
            <button type="button" onClick={() => chooseTask(question.id)}>{t('today.showTask')}</button>
          </article>)}
          {ready && !approvals.length && !questions.length && <p className="dshpa-muted">{t('today.clear')}</p>}
        </section>
        <section className="dshpa-section" aria-labelledby="dshpa-results">
          <h2 id="dshpa-results">{t('today.results')} {ready && <span>{shownResults.length}</span>}</h2>
          {!ready ? null : shownResults.length ? taskRows(shownResults)
            : <p className="dshpa-muted">{query && results.length ? t('today.noMatch') : t('today.noResults')}</p>}
        </section>
        {snapshot?.schedules && <Reminders items={snapshot.schedules.reminders} t={t} />}
        {writable && snapshot?.proactiveNotices?.map(notice => <article key={notice.id} className="dshpa-card">
          <h3>{t('suggestions.notice')}</h3><p>{notice.summary}</p>
        </article>)}
        <section className="dshpa-section" aria-labelledby="dshpa-other">
          <h2 id="dshpa-other">{t('today.routine')} {ready && <span>{shownRoutine.length}</span>}</h2>
          {!ready ? null : shownRoutine.length ? taskRows(shownRoutine)
            : <p className="dshpa-muted">{query && routine.length ? t('today.noMatch') : t('today.noTasks')}</p>}
        </section>
        {ready && nextCursor && <button type="button" disabled={loadingMore} onClick={() => { void loadMore() }}>
          {t(loadingMore ? 'connection.loading' : 'action.loadMore')}
        </button>}
      </section>
      <section className="dshpa-detail-slot" aria-label={t('detail.heading')}>
        {task && <div className="dshpa-actions">
          <button type="button" onClick={() => {
            // Return to the list and hand focus back to the row that was open.
            focusAfterLoad.current = task.id
            memory.taskId = undefined
            changed()
          }}>{t('action.backToList')}</button>
        </div>}
        {task && <TaskDetail task={task} project={snapshot?.projects.find(project => project.id === task.projectId)}
          outcome={outcomeFor(`task:${task.id}`, task.version)}
          workerConfigured={snapshot?.workerConfigured === true && !snapshot.recoveryMode} t={t} writable={writable}
          canOpenSession={writable && snapshot?.sessions.some(session => session.id === task.sessionId) === true}
          busy={mutations.current.has(`task:${task.id}`)} headingRef={heading}
          redirectDraft={memory.redirect.get(task.id) ?? ''} answerDraft={memory.answer.get(task.id) ?? ''}
          onRedirectDraft={text => { memory.redirect.set(task.id, text); changed() }}
          onAnswerDraft={text => { memory.answer.set(task.id, text); changed() }}
          submit={submitTask} openSession={id => { void open(id) }} download={(id, artifact) => { void download(id, artifact) }}
          isDownloading={id => mutations.current.has(`artifact:${id}`)}
          preview={(id, artifact) => readArtifact(id, artifact)}
          isPreviewing={id => mutations.current.has(`preview:${id}`)} />}
      </section>
      <div className="dshpa-work">
        <div className="dshpa-actions dshpa-create-actions">
          {(['project', 'task'] as const).map(form => <button key={form} type="button"
            aria-expanded={memory.form === form} onClick={() => {
              const opening = memory.form !== form
              memory.form = opening ? form : undefined
              if (opening && form === 'task' && snapshot) {
                // One available choice needs no extra decision; an unavailable draft is replaced.
                const { projects, sessions } = snapshot
                if (!projects.some(project => project.id === memory.task.projectId) && projects.length === 1) {
                  memory.task.projectId = projects[0]!.id
                }
                if (!sessions.some(session => session.id === memory.task.sessionId) && sessions.length === 1) {
                  memory.task.sessionId = sessions[0]!.id
                }
              }
              changed()
            }}>{t(form === 'project' ? 'action.newProject' : 'action.newTask')}</button>)}
        </div>
        <CreateForm memory={memory} snapshot={snapshot} t={t} writable={writable} changed={changed}
          busy={mutations.current.has(`${memory.form}:create`)} createProject={createProject} createTask={createTask} />
        {snapshot && connected && <Projects key={`projects:${connectionKey}`} projects={writable ? snapshot.projects : []}
          tasks={writable ? snapshot.tasks : []} port={port} mutate={(key, request, acknowledge) => { void mutate(key, request, acknowledge) }}
          chooseTask={chooseTask} current={() => connection.getSnapshot() === connectionKey}
          writable={writable && !snapshot.recoveryMode} busy={mutations.current.has('goal-plan')} t={t} />}
        {snapshot?.usage && <Usage usage={snapshot.usage} t={t} />}
        {snapshot?.mobileConfigured && !snapshot.recoveryMode
          && <MobileDevices key={`mobile:${connectionKey}`} port={port} t={t} />}
        {snapshot?.memoryConfigured && <PersonalMemory t={t} port={port} projects={snapshot.projects} tasks={snapshot.tasks}
          connectionKey={connectionKey} currentConnection={() => connection.getSnapshot()}
          readable={connected && snapshot !== undefined}
          writable={writable && !snapshot.recoveryMode} />}
        {snapshot && !snapshot.recoveryMode && <ReviewedSkills key={`skills:${connectionKey}`} projects={snapshot.projects}
          tasks={snapshot.tasks} port={port} t={t} chooseTask={chooseTask}
          current={() => connection.getSnapshot() === connectionKey} />}
        {snapshot?.knowledgeConfigured && connected && <LocalKnowledge key={`knowledge:${connectionKey}`} t={t} port={port}
          readable={writable && !snapshot.recoveryMode} current={() => connection.getSnapshot() === connectionKey} />}
        {snapshot?.githubRead && connected && <GitHubRead key={`github:${connectionKey}`} t={t} port={port} projectId={snapshot.githubRead.projectId}
          readable={writable && !snapshot.recoveryMode} current={() => connection.getSnapshot() === connectionKey} />}
        {snapshot?.proactiveConfigured && connected && <Suggestions key={`suggestions:${connectionKey}`} snapshot={snapshot} port={port} t={t}
          current={() => connection.getSnapshot() === connectionKey} writable={writable && !snapshot.recoveryMode}
          refresh={() => { void refresh() }} />}
        {snapshot?.schedules && <Routines routines={snapshot.schedules.routines} tasks={snapshot.tasks} t={t}
          writable={writable && !snapshot.recoveryMode} busy={mutations.current.has('routines')}
          submit={(request, acknowledged) => { void mutate('routines', request, acknowledged) }} />}
        {task && writable && <TaskPlanning key={`${connectionKey}:${task.id}:${task.version}`} task={task} tasks={snapshot?.tasks ?? []}
          writable={!snapshot?.recoveryMode} busy={mutations.current.has('task-plan')}
          mutate={(key, request, acknowledge) => { void mutate(key, request, acknowledge) }} t={t} />}
        {task && snapshot?.githubDraft?.projectId === task.projectId && <GitHubDraft
          key={`${connectionKey}:${task.id}`} task={task} t={t} port={port}
          readable={connected && snapshot !== undefined} writable={writable && !snapshot.recoveryMode}
          current={() => connection.getSnapshot() === connectionKey} refresh={() => { void refresh() }} />}
        {task && snapshot?.desktopTargets && <DesktopLaunch key={task.id} task={task} t={t}
          targets={snapshot.desktopTargets} activities={snapshot.desktopActivities ?? []}
          disabled={!writable || Boolean(snapshot.recoveryMode) || !snapshot.workerConfigured || mutations.current.has(`task:${task.id}`)}
          submit={submitTask} />}
        {!task && <section className="dshpa-detail dshpa-empty">
          <h2>{t('detail.heading')}</h2><p className="dshpa-muted">{t('detail.noSelection')}</p>
        </section>}
      </div>
    </div>
  </div>
}
