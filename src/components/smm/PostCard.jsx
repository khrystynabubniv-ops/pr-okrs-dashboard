import { useState } from 'react'
import { ExternalLink, FlaskConical, Info } from 'lucide-react'
import { formatDecimal, formatNumber, setSmmPostVariantOverride } from '../../lib/smmData'
import {
  BENCHMARK_TAG_CLASSES,
  POST_TAG_CLASSES,
  POST_TYPE_LABELS,
  formatPostDate,
} from '../../lib/smmFormat'

export function PostCard({ post, goalViews, onVariantChange }) {
  const [savingVariant, setSavingVariant] = useState(false)
  const isTrial = post.variantTag === 'Пробний'
  const canToggleTrial = isTrial || (post.type === 'reel' && !post.collabOwner)
  const isReel = post.type === 'reel'
  const mainValue = isReel ? post.views : post.reach || post.views
  const engagement = post.engagement || {}
  const missing = new Set(post.missingMetrics || [])
  const shown = (key) => !missing.has(key)
  const mainKey = isReel ? 'views' : missing.has('reach') ? 'views' : 'reach'
  const hasComments = Number(engagement.comments) > 0
  const interactions =
    Number(engagement.likes || 0) +
    Number(engagement.shares || 0) +
    Number(engagement.saves || 0) +
    Number(engagement.comments || 0)

  async function handleToggleVariant(event) {
    event.preventDefault()
    event.stopPropagation()
    if (savingVariant) return

    setSavingVariant(true)
    try {
      await setSmmPostVariantOverride(post.id, isTrial ? 'regular' : 'trial')
      await onVariantChange?.()
    } finally {
      setSavingVariant(false)
    }
  }

  const body = (
    <>
      <div className="sm-post-cover">
        {post.thumbnailUrl ? (
          <img src={post.thumbnailUrl} alt="" loading="lazy" />
        ) : (
          <span>Meta не віддала картинку</span>
        )}
        {/* Пробними бувають тільки власні рілз; на позначеному пості кнопка лишається, щоб зняти позначку. */}
        {canToggleTrial ? (
          <button
            type="button"
            onClick={handleToggleVariant}
            disabled={savingVariant}
            title={isTrial ? 'Прибрати позначку «Пробний»' : 'Позначити як «Пробний»'}
            aria-label={isTrial ? 'Прибрати позначку «Пробний»' : 'Позначити як «Пробний»'}
            aria-pressed={isTrial}
            className={`sm-trial-toggle ${isTrial ? 'is-on' : ''}`}
          >
            <FlaskConical className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted">
          <span className="inline-flex items-center gap-1.5">
            {POST_TYPE_LABELS[post.type] || post.type} · {formatPostDate(post.publishedAt)}
            {post.permalink ? (
              <ExternalLink className="h-3.5 w-3.5" aria-label="Відкрити в Instagram" />
            ) : null}
          </span>
          <span className="flex flex-wrap justify-end gap-1.5">
            {isTrial ? <span className="sm-tag sm-tag-violet">Пробний</span> : null}
            {post.collabOwner ? (
              <span
                className="sm-tag sm-tag-sky"
                title={post.collabOwner === 'collab' ? 'Колаб-пост' : `Колаб-пост акаунта @${post.collabOwner}`}
              >
                Колаб{post.collabOwner === 'collab' ? '' : ` · @${post.collabOwner}`}
              </span>
            ) : null}
            {post.tag ? (
              <span className={`sm-tag ${POST_TAG_CLASSES[post.tag] || 'sm-tag-mute'}`}>
                {post.tag}
              </span>
            ) : null}
            {post.benchmark ? (
              <span className={`sm-tag ${BENCHMARK_TAG_CLASSES[post.benchmark.status] || 'sm-tag-warn'}`}>
                {post.benchmark.label}
              </span>
            ) : null}
          </span>
        </div>

        {shown(mainKey) ? (
          <div>
            <p className="sm-num text-[28px] leading-none">{formatOptional(mainValue)}</p>
            <p className="mt-1 text-xs text-muted">{isReel ? 'views' : 'reach'}</p>
          </div>
        ) : null}

        {shown('shares') && shown('saves') ? (
          <div className="sm-stat sm-stat-soft flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="sm-label">Interactions</p>
              <p className="mt-0.5 text-xs text-muted">
                Likes + Shares + Saves{hasComments ? ' + Comments' : ''}
              </p>
            </div>
            <p className="sm-num text-lg">{formatNumber(interactions)}</p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          {shown('likes') ? <Stat label="Likes" value={formatOptional(engagement.likes)} /> : null}
          {shown('newFollowers') ? (
            <Stat
              label="New followers"
              accent
              value={
                post.newFollowers === null || post.newFollowers === undefined
                  ? '—'
                  : `+${formatNumber(post.newFollowers)}`
              }
              help={
                post.newFollowers === null || post.newFollowers === undefined
                  ? post.newFollowersUnavailableReason || 'Meta не повернула follows для цього поста.'
                  : ''
              }
            />
          ) : null}
          {shown('shares') ? <Stat label="Shares" value={formatOptional(engagement.shares)} /> : null}
          {shown('saves') ? <Stat label="Saves" value={formatOptional(engagement.saves)} /> : null}
          {shown('reach') ? <Stat label="Reach" value={formatOptional(post.reach)} /> : null}
          {isReel && shown('avgWatchTime') ? (
            <Stat
              label="Avg watch time"
              value={post.avgWatchTimeSeconds ? `${formatDecimal(post.avgWatchTimeSeconds)} c` : '—'}
            />
          ) : null}
          {(!isReel || !shown('avgWatchTime')) && shown('comments') ? (
            <Stat label="Comments" value={formatOptional(engagement.comments)} />
          ) : null}
          {isReel && goalViews && shown('views') ? (
            <div className="sm-stat sm-stat-accent col-span-2 flex items-center justify-between">
              <p className="sm-label">Goal views</p>
              <p className="sm-num text-[15px]">{formatNumber(goalViews)}</p>
            </div>
          ) : null}
        </div>

        {missing.size ? (
          // Заповнює місце схованих цифр, щоб картка в рядку не мала порожнечі.
          <div className="flex min-h-[72px] flex-1 items-center justify-center rounded-[10px] border border-dashed border-line bg-surface-2 px-4 py-3 text-center">
            <p className="m-0 max-w-[260px] text-xs leading-relaxed text-muted">
              Це колаборація: решту статистики Meta віддає тільки автору поста
              {post.collabOwner && post.collabOwner !== 'collab' ? ` (@${post.collabOwner})` : ''}.
            </p>
          </div>
        ) : null}
      </div>
    </>
  )

  if (!post.permalink) {
    return <article className="sm-card sm-post-card">{body}</article>
  }

  return (
    <a
      href={post.permalink}
      target="_blank"
      rel="noreferrer"
      className="sm-card sm-post-card"
      aria-label={`Відкрити ${POST_TYPE_LABELS[post.type] || 'пост'} від ${formatPostDate(post.publishedAt)} в Instagram`}
    >
      {body}
    </a>
  )
}

function Stat({ label, value, accent = false, help = '' }) {
  return (
    <div className={`sm-stat ${accent ? 'sm-stat-accent' : ''}`}>
      <p className="sm-label flex items-center gap-1">
        <span>{label}</span>
        {help ? (
          <span title={help} aria-label={help} className="inline-flex shrink-0">
            <Info className="h-3 w-3" />
          </span>
        ) : null}
      </p>
      <p className="sm-num mt-0.5 text-[15px]">{value}</p>
    </div>
  )
}

function formatOptional(value) {
  return value === null || value === undefined ? '—' : formatNumber(value)
}
