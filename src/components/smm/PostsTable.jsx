import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { formatNumber, setSmmPostVariantOverride } from '../../lib/smmData'
import {
  BENCHMARK_TAG_CLASSES,
  POST_TAG_CLASSES,
  POST_TYPE_LABELS,
  formatPostDate,
} from '../../lib/smmFormat'

export function PostsTable({ posts = [], onVariantChange }) {
  return (
    <section className="sm-card min-w-0 overflow-hidden">
      <div className="ui-table-shell border-0">
        <table className="ui-table">
          <thead>
            <tr>
              <th>Пост</th>
              <th className="text-right">Views / Reach</th>
              <th className="text-right">Likes</th>
              <th className="text-right">Comments</th>
              <th className="text-right">Shares</th>
              <th className="text-right">Saves</th>
              <th className="text-right">Interactions</th>
              <th className="text-right">New followers</th>
            </tr>
          </thead>
          <tbody>
            {posts.length ? (
              posts.map((post) => (
                <PostsTableRow key={post.id} post={post} onVariantChange={onVariantChange} />
              ))
            ) : (
              <tr>
                <td colSpan={8} className="py-6 text-center text-sm text-ink3">
                  Немає публікацій за цим фільтром.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function PostsTableRow({ post, onVariantChange }) {
  const [savingVariant, setSavingVariant] = useState(false)
  const isTrial = post.variantTag === 'Пробний'
  const canToggleTrial = isTrial || (post.type === 'reel' && !post.collabOwner)
  const isReel = post.type === 'reel'
  const engagement = post.engagement || {}
  const interactions =
    Number(engagement.likes || 0) +
    Number(engagement.shares || 0) +
    Number(engagement.saves || 0) +
    Number(engagement.comments || 0)
  const missing = new Set(post.missingMetrics || [])
  const collabNote = 'Колаборація: Meta віддає цю статистику тільки автору поста.'
  const cell = (key, value, prefix = '') =>
    missing.has(key) ? (
      <span title={collabNote} className="text-ink3">—</span>
    ) : (
      `${prefix}${formatNumber(value || 0)}`
    )
  const mainKey = isReel || missing.has('reach') ? 'views' : 'reach'

  async function handleToggleVariant() {
    if (savingVariant) return

    setSavingVariant(true)
    try {
      await setSmmPostVariantOverride(post.id, isTrial ? 'regular' : 'trial')
      await onVariantChange?.()
    } finally {
      setSavingVariant(false)
    }
  }

  return (
    <tr>
      <td className="max-w-xs">
        <a
          href={post.permalink || undefined}
          target={post.permalink ? '_blank' : undefined}
          rel={post.permalink ? 'noreferrer' : undefined}
          className="line-clamp-2 text-sm font-semibold text-ink no-underline hover:underline"
          title={post.caption || ''}
        >
          {post.caption || 'Без підпису'}
        </a>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="sm-tag sm-tag-mute">
            {POST_TYPE_LABELS[post.type] || post.type} · {formatPostDate(post.publishedAt)}
          </span>
          {isTrial ? <span className="sm-tag sm-tag-violet">Пробний</span> : null}
          {post.collabOwner ? (
            <span className="sm-tag sm-tag-sky">
              Колаб{post.collabOwner === 'collab' ? '' : ` · @${post.collabOwner}`}
            </span>
          ) : null}
          {post.tag ? (
            <span className={`sm-tag ${POST_TAG_CLASSES[post.tag] || 'sm-tag-mute'}`}>{post.tag}</span>
          ) : null}
          {post.benchmark ? (
            <span className={`sm-tag ${BENCHMARK_TAG_CLASSES[post.benchmark.status] || 'sm-tag-warn'}`}>
              {post.benchmark.label}
            </span>
          ) : null}
          {/* Пробними бувають тільки власні рілз; на позначеному пості кнопка лишається, щоб зняти позначку. */}
          {canToggleTrial ? (
            <button
              type="button"
              onClick={handleToggleVariant}
              disabled={savingVariant}
              title={isTrial ? 'Прибрати позначку «Пробний»' : 'Позначити як «Пробний»'}
              aria-label={isTrial ? 'Прибрати позначку «Пробний»' : 'Позначити як «Пробний»'}
              aria-pressed={isTrial}
              className={`inline-grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 ring-inset transition disabled:opacity-60 ${
                isTrial
                  ? 'bg-accent text-white ring-accent'
                  : 'text-ink3 ring-line hover:text-accent-d'
              }`}
            >
              <FlaskConical className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </td>
      <td className="mono whitespace-nowrap text-right font-semibold text-ink">
        {cell(mainKey, isReel ? post.views : post.reach || post.views)}
        <span className="ml-1 text-[11px] font-medium text-ink3">{isReel ? 'views' : 'reach'}</span>
      </td>
      <td className="mono whitespace-nowrap text-right text-ink2">{cell('likes', engagement.likes)}</td>
      <td className="mono whitespace-nowrap text-right text-ink2">{cell('comments', engagement.comments)}</td>
      <td className="mono whitespace-nowrap text-right text-ink2">{cell('shares', engagement.shares)}</td>
      <td className="mono whitespace-nowrap text-right text-ink2">{cell('saves', engagement.saves)}</td>
      <td className="mono whitespace-nowrap text-right font-semibold text-ink">{missing.has('shares') || missing.has('saves') ? cell('shares', 0) : formatNumber(interactions)}</td>
      <td className="mono whitespace-nowrap text-right font-semibold text-accent-d">
        {missing.has('newFollowers')
          ? cell('newFollowers', 0)
          : post.newFollowers === null || post.newFollowers === undefined
            ? '—'
            : `+${formatNumber(post.newFollowers)}`}
      </td>
    </tr>
  )
}
