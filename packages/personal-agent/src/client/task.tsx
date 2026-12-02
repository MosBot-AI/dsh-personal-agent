import { useEffect, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import type { InboxApproval, InboxArtifact, InboxProject, InboxRequest, InboxTask, MobileDeviceSummary } from '../inbox/protocol.js'
import { formatTime, type Translate } from './copy.js'

export function requestId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function TaskStatus({ task, t }: { task: InboxTask; t: Translate }) {
  return <span className="dshpa-status" data-state={task.status}>{t(`task.status.${task.status}`)}</span>
}

export type MutationOutcomeState = 'pending' | 'confirmed' | 'unknown' | 'failed'
export interface MutationOutcome { readonly version?: number; readonly state: MutationOutcomeState }

const outcomeLabel = {
  pending: 'mutation.pending', confirmed: 'mutation.confirmed', unknown: 'mutation.unknown', failed: 'mutation.failed',
} as const
const outcomeState = { pending: 'verifying', confirmed: 'completed', unknown: 'uncertain', failed: 'failed' } as const

/** In-place feedback for one submitted action, keyed by the version it answered. */
export function MutationStatus({ outcome, t }: { outcome?: MutationOutcomeState; t: Translate }) {
  if (!outcome) return null
  return <span className="dshpa-status" data-state={outcomeState[outcome]} role="status">{t(outcomeLabel[outcome])}</span>
}

interface ApprovalProps {
  readonly approval: InboxApproval
  readonly task?: InboxTask
  readonly disabled: boolean
  readonly reviewers?: readonly Pick<MobileDeviceSummary, 'deviceId' | 'label'>[]
  readonly t: Translate
  readonly outcome?: MutationOutcomeState
  readonly submit: (request: InboxRequest) => void
  readonly viewTask: (id: string) => void
}

export function ApprovalCard({ approval, task, disabled, reviewers, outcome, t, submit, viewTask }: ApprovalProps) {
  const expired = Date.parse(approval.expiresAt) <= Date.now()
  const fence = { requestId: approval.id, expectedVersion: approval.version, digest: approval.digest }
  const decide = (decision: 'approve' | 'deny') => submit({ type: 'approval', ...fence, decision })
  const assigned = approval.mobileDeviceId
  function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const id = new FormData(event.currentTarget).get('reviewer')
    if (!disabled && !expired && typeof id === 'string' && reviewers?.some(device => device.deviceId === id)) {
      submit({ type: 'mobile_review', ...fence, deviceId: id })
    }
  }
  return <article className="dshpa-card dshpa-attention">
    <h3>{t('today.approval')}</h3>
    {task && <p className="dshpa-summary">{task.outcome}</p>}
    <dl className="dshpa-fields">
      <dt>{t('approval.kind')}</dt><dd>{approval.kind}</dd>
      <dt>{t('approval.account')}</dt><dd>{approval.accountId}</dd>
      <dt>{t('approval.resource')}</dt><dd>{approval.resourceRef}</dd>
      {approval.recipient && <><dt>{t('approval.recipient')}</dt><dd>{approval.recipient}</dd></>}
      {approval.dataScope.length > 0 && <><dt>{t('approval.dataScope')}</dt><dd>{approval.dataScope.join(', ')}</dd></>}
      <dt>{t('approval.digest')}</dt><dd><code>{approval.digest}</code></dd>
      <dt>{t('approval.expires')}</dt><dd><time dateTime={approval.expiresAt}>{formatTime(approval.expiresAt, t)}</time></dd>
    </dl>
    <details className="dshpa-preview" open>
      <summary>{t('approval.preview')}</summary>
      <pre>{approval.preview}</pre>
    </details>
    {assigned ? <div className="dshpa-actions">
      <span>{t('approval.mobileAssigned')} {reviewers?.find(device => device.deviceId === assigned)?.label}</span>
      <button type="button" disabled={disabled || expired}
        onClick={() => submit({ type: 'mobile_review', ...fence, deviceId: null })}>{t('approval.mobileRecall')}</button>
    </div> : Boolean(reviewers?.length) && <form className="dshpa-actions" onSubmit={move}>
      <label>{t('approval.mobileDevice')} <select name="reviewer" required defaultValue="" disabled={disabled || expired}>
        <option value="" disabled>{t('approval.mobileDevice')}</option>
        {reviewers?.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
      </select></label>
      <button disabled={disabled || expired}>{t('approval.mobileSend')}</button>
    </form>}
    <div className="dshpa-actions">
      <MutationStatus outcome={outcome} t={t} />
      <button type="button" className="dshpa-primary" disabled={disabled || expired || Boolean(assigned)} onClick={() => decide('approve')}>
        {t('action.approve')}
      </button>
      <button type="button" disabled={disabled || expired || Boolean(assigned)} onClick={() => decide('deny')}>{t('action.deny')}</button>
      {task && <button type="button" onClick={() => viewTask(task.id)}>{t('today.showTask')}</button>}
    </div>
  </article>
}

const terminal = new Set<InboxTask['status']>(['completed', 'cancelled', 'failed', 'cancelling', 'reconciliation_required'])

export interface TaskDetailProps {
  readonly task: InboxTask
  readonly project?: InboxProject
  readonly workerConfigured: boolean
  readonly canOpenSession: boolean
  readonly writable: boolean
  readonly busy: boolean
  readonly redirectDraft: string
  readonly answerDraft: string
  readonly headingRef: RefObject<HTMLHeadingElement>
  readonly t: Translate
  readonly onRedirectDraft: (text: string) => void
  readonly onAnswerDraft: (text: string) => void
  readonly submit: (request: InboxRequest) => void
  readonly openSession: (id: string) => void
  readonly download: (taskId: string, artifact: InboxArtifact) => void
  readonly isDownloading: (artifactId: string) => boolean
  readonly preview: (taskId: string, artifact: InboxArtifact) => Promise<string | undefined>
  readonly isPreviewing: (artifactId: string) => boolean
  readonly outcome?: MutationOutcomeState
}

const previewLimit = 8_000

function isPreviewable(mediaType: string): boolean {
  return mediaType.startsWith('text/') || /(json|markdown|yaml|xml)/iu.test(mediaType)
}

type PreviewState =
  | { readonly id: string; readonly version: number; readonly kind: 'loading' }
  | { readonly id: string; readonly version: number; readonly kind: 'text'; readonly text: string; readonly truncated: boolean }
  | { readonly id: string; readonly version: number; readonly kind: 'unavailable' }

export function TaskDetail(props: TaskDetailProps) {
  const { task, project, t } = props
  const [preview, setPreview] = useState<PreviewState>()
  const previewSequence = useRef(0)
  useEffect(() => () => { previewSequence.current += 1 }, [])

  async function loadPreview(artifact: InboxArtifact) {
    if (!props.writable || props.isPreviewing(artifact.id)) return
    const sequence = ++previewSequence.current
    setPreview({ id: artifact.id, version: artifact.version, kind: 'loading' })
    const text = await props.preview(task.id, artifact)
    if (previewSequence.current !== sequence) return
    setPreview(text === undefined ? { id: artifact.id, version: artifact.version, kind: 'unavailable' }
      : { id: artifact.id, version: artifact.version, kind: 'text',
        text: text.slice(0, previewLimit), truncated: text.length > previewLimit })
  }

  const control = { taskId: task.id, expectedVersion: task.version }
  const disabled = !props.writable || props.busy
  const stopped = terminal.has(task.status)
  const wait = task.wait
  const asking = task.status === 'waiting_input' && wait?.reason === 'input'

  function redirect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || !props.redirectDraft.trim()) return
    props.submit({ type: 'redirect', ...control, cursor: requestId(), text: props.redirectDraft })
  }

  function answer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || !wait || !props.answerDraft.trim()) return
    props.submit({
      type: 'answer', ...control, referenceId: wait.referenceId, cursor: requestId(), text: props.answerDraft,
    })
  }

  return <section className="dshpa-detail" aria-labelledby="dshpa-task-heading">
    <div className="dshpa-detail-head">
      <div>
        <p className="dshpa-kicker">{project?.title ?? t('detail.heading')}</p>
        <h2 ref={props.headingRef} id="dshpa-task-heading" tabIndex={-1}>{task.outcome}</h2>
      </div>
      <TaskStatus task={task} t={t} />
    </div>
    <p className="dshpa-muted" role="status">
      {t(task.runtime === 'active' ? 'detail.runtimeActive'
        : task.runtime === 'inactive' ? 'detail.runtimeInactive' : 'detail.runtimeUnknown')}
    </p>
    {wait && <aside className="dshpa-card dshpa-attention">
      <h3>{asking ? t('detail.pendingInput') : t(`task.status.${task.status}`)}</h3>
      <p>{wait.prompt}</p>
      {wait.notBefore && <p className="dshpa-muted">{t('detail.retryAfter')} <time dateTime={wait.notBefore}>{formatTime(wait.notBefore, t)}</time></p>}
      {asking && <form className="dshpa-form" onSubmit={answer}>
        <label>{t('form.answer')}
          <textarea required rows={3} maxLength={4000} value={props.answerDraft}
            onChange={event => props.onAnswerDraft(event.currentTarget.value)} />
        </label>
        <button className="dshpa-primary" disabled={disabled || !props.answerDraft.trim()}>{t('action.answer')}</button>
      </form>}
    </aside>}
    <div className="dshpa-actions dshpa-controls">
      <MutationStatus outcome={props.outcome} t={t} />
      {task.sessionId && <button type="button" disabled={!props.canOpenSession} onClick={() => {
        if (task.sessionId) props.openSession(task.sessionId)
      }}>{t('action.openConversation')}</button>}
      {task.status === 'queued' && !task.desktopApplication && <button type="button" className="dshpa-primary"
        disabled={disabled || !props.workerConfigured || task.runtime !== 'inactive'}
        onClick={() => props.submit({ type: 'start', ...control, cursor: requestId() })}>{t('action.start')}</button>}
      {!stopped && task.status !== 'paused' && <button type="button" disabled={disabled}
        onClick={() => props.submit({ type: 'pause', ...control, commandId: requestId() })}>{t('action.pause')}</button>}
      {!task.desktopApplication && (task.status === 'paused' && task.canResumeCompute !== false || task.canResumeCompute === true) && <button type="button" className="dshpa-primary"
        disabled={disabled || task.runtime !== 'inactive' || !props.workerConfigured}
        onClick={() => props.submit({ type: 'resume', ...control, commandId: requestId() })}>{t('action.resume')}</button>}
      {!stopped && <button type="button" className="dshpa-danger" disabled={disabled}
        onClick={() => props.submit({ type: 'cancel', ...control, commandId: requestId() })}>{t('action.cancel')}</button>}
    </div>
    {task.status === 'queued' && !props.workerConfigured && <p className="dshpa-muted">{t('detail.noWorker')}</p>}
    {task.status === 'running' && <p className="dshpa-muted">{t('detail.controlNotice')}</p>}
    {task.progress && <section className="dshpa-card" aria-label={t('detail.progress')}>
      <h3>{t('detail.progress')}</h3>
      <p>{task.progress.summary}</p>
      <time className="dshpa-muted" dateTime={task.progress.at}>{formatTime(task.progress.at, t)}</time>
    </section>}
    {task.status === 'running' && task.runtime === 'active' && <form className="dshpa-form dshpa-card" onSubmit={redirect}>
      <label>{t('form.redirect')}
        <textarea required rows={3} maxLength={4000} value={props.redirectDraft}
          onChange={event => props.onRedirectDraft(event.currentTarget.value)} />
      </label>
      <button disabled={disabled || !props.redirectDraft.trim()}>{t('action.redirect')}</button>
    </form>}
    {(task.verifiedAt || task.artifacts.length > 0) && <section className="dshpa-card"
      aria-label={t(task.verifiedAt ? 'detail.verified' : 'detail.candidate')}>
      <h3>{t(task.verifiedAt ? 'detail.verified' : 'detail.candidate')}</h3>
      {task.verifiedAt && <p className="dshpa-muted">{t('detail.verifiedAt')} <time dateTime={task.verifiedAt}>{formatTime(task.verifiedAt, t)}</time></p>}
      {task.canAccept && <p className="dshpa-muted">{t('detail.reviewCandidate')}</p>}
      {task.artifacts.length > 0 && <>
        <h4>{t('detail.artifacts')}</h4>
        <ul className="dshpa-artifacts">{task.artifacts.map(artifact => <li key={artifact.id}>
          <div><strong>{artifact.id}</strong><small>{artifact.mediaType} · {t('detail.version')} {artifact.version}</small></div>
          <div className="dshpa-actions">
            {isPreviewable(artifact.mediaType) && <button type="button" disabled={!props.writable || props.isPreviewing(artifact.id)}
              aria-label={`${t('action.preview')} ${artifact.id}`}
              onClick={() => { void loadPreview(artifact) }}>{t('action.preview')}</button>}
            <button type="button" disabled={!props.writable || props.isDownloading(artifact.id)}
              aria-label={`${t('action.download')} ${artifact.id}`}
              onClick={() => props.download(task.id, artifact)}>{t('action.download')}</button>
          </div>
        </li>)}</ul>
        {preview && task.artifacts.some(artifact => artifact.id === preview.id && artifact.version === preview.version) && <>
          {preview.kind === 'loading' && <p className="dshpa-muted" role="status">{t('connection.loading')}</p>}
          {preview.kind === 'unavailable' && <p className="dshpa-muted" role="status">{t('detail.previewUnavailable')}</p>}
          {preview.kind === 'text' && <pre className="dshpa-artifact-preview" role="region" tabIndex={0}
            aria-label={`${t('action.preview')} ${preview.id}`}>{preview.text}</pre>}
          {preview.kind === 'text' && preview.truncated && <p className="dshpa-muted">{t('detail.previewTruncated')}</p>}
        </>}
      </>}
      {task.deliveries.length > 0 && <>
        <h4>{t('detail.deliveries')}</h4>
        <ul className="dshpa-deliveries">{task.deliveries.map(delivery => <li key={delivery.id}>
          <span className="dshpa-status" data-state={delivery.status}>{t(`delivery.status.${delivery.status}`)}</span>
        </li>)}</ul>
      </>}
      {task.canAccept && <button type="button" className="dshpa-primary" disabled={disabled}
        onClick={() => props.submit({ type: 'accept_result', ...control })}>{t('action.acceptResult')}</button>}
    </section>}
  </section>
}
