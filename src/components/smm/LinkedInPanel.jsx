import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ExternalLink, Info, Pencil, RefreshCw } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { formatNumber } from '../../lib/smmData'
import { formatDateShort, formatDateTime } from '../../lib/smmFormat'
import { PdfCover } from './PdfCover'

const COMMENT_HINT =
  "Необов'язково. Тут можна лишити свою примітку до місяця, наприклад, чому просіли покази."

export function LinkedInPanel({ monthKey }) {
  const [state, setState] = useState({ monthKey, data: null, loading: true, error: '' })
  const [syncing, setSyncing] = useState(false)

  if (state.monthKey !== monthKey) {
    setState({ monthKey, data: null, loading: true, error: '' })
  }

  const load = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/smm/linkedin?month=${encodeURIComponent(monthKey)}`, {
        skipQueryCache: true,
      })
      setState({ monthKey, data, loading: false, error: '' })
      return data
    } catch (error) {
      setState({ monthKey, data: null, loading: false, error: error.message || 'LinkedIn не відповів.' })
      return null
    }
  }, [monthKey])

  useEffect(() => {
    if (!monthKey) return undefined
    let timer = null
    let cancelled = false

    load().then((data) => {
      // Фонове оновлення вже йде на сервері: перечитуємо, коли воно мало б закінчитись.
      if (!cancelled && data?.syncing) timer = window.setTimeout(load, 15000)
    })

    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [load, monthKey])

  async function refresh() {
    setSyncing(true)
    try {
      const data = await apiRequest('/api/smm/linkedin/sync', {
        method: 'POST',
        body: JSON.stringify({ month: monthKey }),
      })
      setState({ monthKey, data, loading: false, error: '' })
    } catch (error) {
      setState((current) => ({ ...current, error: error.message || 'Не вдалося оновити LinkedIn.' }))
    } finally {
      setSyncing(false)
    }
  }

  const { data } = state
  const metrics = data?.metrics
  const unavailable = metrics?.unavailable || {}

  return (
    <section id="linkedin" className="sm-panel">
      <div className="sm-panel-head">
        <h2 className="sm-panel-title">LinkedIn · Business Account</h2>
        {data?.configured ? (
          <div className="flex flex-wrap items-center gap-3">
            {data.syncedAt ? (
              <p className="sm-panel-note">Оновлено {formatDateTime(data.syncedAt)}</p>
            ) : null}
            <button type="button" className="sm-btn" onClick={refresh} disabled={syncing || state.loading}>
              <RefreshCw className={`h-4 w-4 ${syncing || data.syncing ? 'animate-spin' : ''}`} />
              Оновити
            </button>
          </div>
        ) : null}
      </div>

      <div className="sm-panel-body">
        {state.error ? <Banner title="LinkedIn не відповідає" text={state.error} /> : null}

        {data?.staleReason ? (
          <Banner
            title={
              data.syncedAt
                ? `LinkedIn не відповідає — показуємо дані від ${formatDateTime(data.syncedAt)}`
                : 'LinkedIn не відповідає'
            }
            text={data.staleReason}
          />
        ) : null}

        {data && !data.configured ? (
          <p className="sm-card m-0 px-4 py-4 text-sm text-muted">{data.message}</p>
        ) : null}

        {state.loading || (data?.configured && !metrics && data?.syncing) ? (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))]">
            {[1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="h-24 animate-pulse rounded-[10px] bg-line2/70" />
            ))}
          </div>
        ) : null}

        {metrics ? (
          <>
            <div className="sm-kpi-grid">
              <Metric label="Posts" value={metrics.posts} reason={unavailable.posts} />
              <Metric
                label="New followers"
                value={metrics.newFollowers}
                reason={unavailable.newFollowers}
                signed
                detail={
                  Number.isFinite(metrics.totalFollowers)
                    ? `${formatNumber(metrics.totalFollowers)} загалом`
                    : ''
                }
              />
              <Metric label="Page views" value={metrics.pageViews} reason={unavailable.pageViews} />
              <Metric
                label="Unique visitors"
                value={metrics.uniqueVisitors}
                reason={unavailable.uniqueVisitors || unavailable.pageViews}
              />
              <Metric label="Impressions" value={metrics.impressions} reason={unavailable.impressions} />
            </div>

            <div>
              <p className="m-0 mb-3 font-semibold text-ink">Пости</p>
              {data.posts?.length ? (
                <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
                  {data.posts.map((post) => (
                    <LinkedInPostCard key={`${post.urn}-${data.syncedAt}`} post={post} />
                  ))}
                </div>
              ) : (
                <p className="sm-card m-0 px-4 py-6 text-center text-sm text-muted">
                  {unavailable.posts
                    ? `LinkedIn не віддав список постів: ${unavailable.posts}`
                    : 'За цей місяць постів у стрічці сторінки не було.'}
                </p>
              )}
            </div>
          </>
        ) : null}

        {data && !state.loading ? <MonthComment monthKey={monthKey} initial={data.comment} /> : null}
      </div>
    </section>
  )
}

function Banner({ title, text }) {
  return (
    <div className="flex items-start gap-3 rounded-[10px] border border-warn/30 bg-warn-soft px-4 py-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
      <div>
        <p className="m-0 text-sm font-semibold text-ink">{title}</p>
        <p className="m-0 mt-1 text-sm leading-5 text-ink2">{text}</p>
      </div>
    </div>
  )
}

function Metric({ label, value, reason, signed = false, detail = '' }) {
  const hasValue = value !== null && value !== undefined
  const text = !hasValue
    ? '—'
    : signed
      ? `${value > 0 ? '+' : ''}${formatNumber(value)}`
      : formatNumber(value)

  return (
    <article className="sm-card sm-kpi">
      <p className="sm-label">{label}</p>
      <p
        className={`sm-num mt-3 flex items-center gap-1.5 text-[30px] leading-none ${
          signed && hasValue && value > 0 ? 'text-good' : ''
        }`}
      >
        {text}
        {!hasValue ? (
          <span
            title={reason || 'LinkedIn не віддав це поле.'}
            aria-label={reason || 'LinkedIn не віддав це поле.'}
            className="inline-flex text-muted"
          >
            <Info className="h-4 w-4" />
          </span>
        ) : null}
      </p>
      {detail ? <p className="mt-2.5 text-[13px] text-muted">{detail}</p> : null}
    </article>
  )
}

function LinkedInPostCard({ post }) {
  const [imageFailed, setImageFailed] = useState(false)

  return (
    <a
      href={post.url}
      target="_blank"
      rel="noreferrer"
      className="sm-card sm-post-card"
      aria-label={`Відкрити пост від ${formatDateShort(post.publishedAt)} на LinkedIn`}
    >
      <div className="sm-post-cover">
        {post.imageUrl && !imageFailed && post.imageKind === 'pdf' ? (
          <PdfCover src={post.imageUrl} onError={() => setImageFailed(true)} />
        ) : post.imageUrl && !imageFailed ? (
          <img src={post.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} />
        ) : (
          <span>Без картинки</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <p className="m-0 inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
          {formatDateShort(post.publishedAt)}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </p>
        <p className="m-0 line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-ink">
          {post.text || 'Без тексту'}
        </p>
        <div className="mt-auto grid grid-cols-2 gap-2">
          <PostStat label="Impressions" value={post.impressions} />
          <PostStat label="Clicks" value={post.clicks} />
          <PostStat label="Likes" value={post.likes} />
          <PostStat label="Comments" value={post.comments} />
        </div>
        <p className="m-0 text-xs text-muted">
          Reposts: {post.reposts === null || post.reposts === undefined ? '—' : formatNumber(post.reposts)}
        </p>
      </div>
    </a>
  )
}

function PostStat({ label, value }) {
  return (
    <div className="sm-stat">
      <p className="sm-label">{label}</p>
      <p className="sm-num mt-0.5 text-[15px]">
        {value === null || value === undefined ? '—' : formatNumber(value)}
      </p>
    </div>
  )
}

function MonthComment({ monthKey, initial }) {
  const [comment, setComment] = useState(initial)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setSaving(true)
    setError('')
    try {
      const result = await apiRequest('/api/smm/linkedin/comment', {
        method: 'PUT',
        body: JSON.stringify({ month: monthKey, text: draft }),
      })
      setComment(result.comment)
      setEditing(false)
    } catch (requestError) {
      setError(requestError.message || 'Не вдалося зберегти.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="sm-card p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 font-semibold text-ink">Коментар</p>
        {!editing ? (
          <button
            type="button"
            className="sm-btn sm-btn-sm"
            onClick={() => {
              setDraft(comment?.text || '')
              setEditing(true)
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            Редагувати
          </button>
        ) : null}
      </div>
      {editing ? (
        <div className="mt-2.5">
          <label htmlFor="sm-linkedin-comment" className="sr-only">
            Коментар до місяця
          </label>
          <textarea
            id="sm-linkedin-comment"
            rows={3}
            className="sm-textarea"
            placeholder={COMMENT_HINT}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
          />
          {error ? <p className="mt-1.5 text-[13px] text-warn">{error}</p> : null}
          <div className="mt-2.5 flex gap-2">
            <button type="button" className="sm-btn sm-btn-primary" onClick={save} disabled={saving}>
              Зберегти
            </button>
            <button type="button" className="sm-btn" onClick={() => setEditing(false)} disabled={saving}>
              Скасувати
            </button>
          </div>
        </div>
      ) : comment?.text ? (
        <>
          <p className="m-0 mt-2.5 whitespace-pre-line text-sm leading-relaxed text-ink">{comment.text}</p>
          <p className="m-0 mt-2 text-xs text-muted">
            Оновлено {formatDateShort(comment.updatedAt)}
            {comment.updatedByName ? ` · ${comment.updatedByName}` : ''}
          </p>
        </>
      ) : (
        <p className="m-0 mt-2.5 text-sm text-muted">{COMMENT_HINT}</p>
      )}
    </div>
  )
}
