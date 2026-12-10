import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Eye, Info, LayoutGrid, PlugZap, Table2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { InstagramIcon } from '../components/icons/InstagramIcon'
import { MonthSelector } from '../components/MonthSelector'
import { ContentNotes } from '../components/smm/ContentNotes'
import { LinkedInPanel } from '../components/smm/LinkedInPanel'
import { PostCard } from '../components/smm/PostCard'
import { PostsTable } from '../components/smm/PostsTable'
import { SmmConclusions } from '../components/smm/SmmConclusions'
import { TrendChart } from '../components/smm/TrendChart'
import { useSmmData } from '../hooks/useSmmData'
import { buildSmmInsightsPayload, formatNumber, monthToIsoMonth } from '../lib/smmData'
import { formatCompact, formatDateTime, monthLocative, pluralUk } from '../lib/smmFormat'
import './Smm.css'

const anchors = [
  { href: '#overview', label: 'Огляд' },
  { href: '#content', label: 'Контент' },
  { href: '#posts', label: 'Пости' },
  { href: '#conclusions', label: 'Висновки' },
  { href: '#linkedin', label: 'LinkedIn' },
]

const TRIAL = 'Пробний'

export function SmmPage({ selectedMonth, onMonthChange }) {
  const [searchParams] = useSearchParams()
  const previewState = searchParams.get('previewState') || ''
  const { data, loading, error, refresh } = useSmmData(selectedMonth, previewState)
  const [connectionNotice, setConnectionNotice] = useState('')
  const [postFilter, setPostFilter] = useState('latest')
  const [postView, setPostView] = useState('cards')
  const monthKey = data?.monthKey || monthToIsoMonth(selectedMonth)
  const insightsPayload = useMemo(() => buildSmmInsightsPayload(data), [data])
  const insightsUnavailableReason = data?.meta?.isEmptyMonth
    ? 'Недостатньо даних для аналізу цього місяця'
    : ''
  const postTabs = useMemo(() => buildPostTabs(data?.posts || []), [data])
  const activePostTab = postTabs.find((tab) => tab.key === postFilter) || postTabs[0]
  const goalViews = data?.targets?.postReelViews || data?.targets?.reelViews || null

  if (loading) {
    return (
      <SmmShell selectedMonth={selectedMonth} onMonthChange={onMonthChange} source="Meta Business Suite">
        <SmmSkeleton />
      </SmmShell>
    )
  }

  if (error) {
    return (
      <SmmShell selectedMonth={selectedMonth} onMonthChange={onMonthChange} source="Meta Business Suite">
        <section className="panel px-6 py-8">
          <div className="flex max-w-3xl items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
            <div>
              <p className="text-sm font-semibold text-ink">Live-дані Meta не завантажились</p>
              <p className="mt-2 text-sm leading-6 text-ink2">{error.message}</p>
              <p className="mt-2 text-sm leading-6 text-ink3">
                Demo-цифри тут більше не показуємо, щоб не плутати їх з реальними показниками
                акаунта.
              </p>
            </div>
          </div>
        </section>
      </SmmShell>
    )
  }

  if (!data) {
    return (
      <SmmShell selectedMonth={selectedMonth} onMonthChange={onMonthChange} source="Meta Business Suite">
        <section className="panel grid min-h-96 place-items-center px-6 py-12 text-center">
          <div className="max-w-md">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-soft text-accent2">
              <InstagramIcon className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-xl font-semibold text-ink">Немає даних з Instagram</h2>
            <p className="mt-2 text-sm leading-6 text-ink2">
              Підключення Meta Business Suite ще не активне для цього workspace.
            </p>
            <button
              type="button"
              onClick={() => setConnectionNotice('Інтеграція в розробці')}
              className="ui-button ui-button-primary mt-5"
            >
              <PlugZap className="h-4 w-4" />
              Підключити Instagram
            </button>
            {connectionNotice ? (
              <p className="mt-3 text-sm font-medium text-ink3">{connectionNotice}</p>
            ) : null}
          </div>
        </section>
      </SmmShell>
    )
  }

  const { kpis, contentByType = {} } = data
  const followersTrend = data.trends?.find((trend) => trend.key === 'followers')
  const reelViewsTrend = data.trends?.find((trend) => trend.key === 'reelViews')
  const postsCount = kpis.postsPerMonth?.value ?? 0
  const allPostsUrl = data.meta?.profileUrl || ''

  return (
    <SmmShell
      selectedMonth={selectedMonth}
      onMonthChange={onMonthChange}
      source={
        data.meta?.frozenAt
          ? `${data.source} · зафіксовано ${formatDateTime(data.meta.frozenAt)}`
          : data.source
      }
      sourceHint={
        data.meta?.frozenAt
          ? 'Цифри місяця зафіксовані в останній день місяця о 23:50–23:59 за Києвом і більше не оновлюються, тож промо з наступного місяця на них не впливає.'
          : ''
      }
    >
      {data.integrationError || data.meta?.accountInsightsError ? (
        <section className="rounded-[10px] border border-warn/30 bg-warmsoft px-4 py-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div>
              <p className="text-sm font-semibold text-ink">
                {data.integrationError
                  ? 'Live-дані Meta не завантажились.'
                  : 'Частина account insights Meta не завантажилась.'}
              </p>
              <p className="mt-1 text-sm leading-5 text-ink2">
                {data.integrationError || data.meta.accountInsightsError}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section id="overview" className="sm-panel">
        <div className="sm-panel-head">
          <h2 className="sm-panel-title">Instagram · Огляд місяця</h2>
        </div>
        <div className="sm-panel-body">
          <div className="sm-kpi-grid">
            <FollowersKpi followers={kpis.followers} />
            <KpiCard
              label="Avg Reels views"
              value={formatOptional(kpis.averageReelViews?.value)}
              badge={percentBadge(kpis.averageReelViews?.deltaPercent)}
              detail={
                kpis.averageReelViews?.value === null
                  ? 'Reels цього місяця ще немає'
                  : 'vs last month, excl. trial Reels'
              }
            />
            <KpiCard
              label="Posts per month"
              value={formatNumber(postsCount)}
              badge={
                kpis.postsPerMonth?.trial
                  ? { text: `+${kpis.postsPerMonth.trial} trial`, tone: 'mute' }
                  : null
              }
              detail={postsBreakdownLabel(kpis.postsPerMonth?.byType)}
            />
            <KpiCard
              label="Shares per month"
              value={formatOptional(kpis.shares?.value)}
              badge={percentBadge(kpis.shares?.deltaPercent)}
              detail="vs last month"
            />
            <GoalKpi goal={kpis.goalProgress} />
          </div>

          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
            {followersTrend ? (
              <TrendChart
                trend={followersTrend}
                headline={formatSigned(kpis.followers?.netFollowers)}
                caption={followersCaption(kpis.followers?.netFollowers)}
                tone={toneForNumber(kpis.followers?.netFollowers)}
                note={`${followersTrend.data?.length || 6} months`}
              />
            ) : null}
            {reelViewsTrend ? (
              <TrendChart
                trend={reelViewsTrend}
                headline={formatCompact(kpis.averageReelViews?.value)}
                caption={reelViewsCaption(kpis.averageReelViews?.deltaPercent)}
                tone={toneForNumber(kpis.averageReelViews?.deltaPercent)}
                note={`${reelViewsTrend.data?.length || 6} months · line = ${formatCompact(reelViewsTrend.target)} goal`}
              />
            ) : null}
          </div>
        </div>
      </section>

      <section id="content" className="sm-panel">
        <div className="sm-panel-head">
          <h2 className="sm-panel-title">Контент місяця</h2>
        </div>
        <div className="sm-panel-body">
          <p className="sm-heading">
            У {monthLocative(monthKey)} ми запостили {formatNumber(postsCount)}{' '}
            {pluralUk(postsCount, 'пост', 'пости', 'постів')}
          </p>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))]">
            <FormatTile
              label="Reels"
              count={contentByType.reel?.count}
              detail={`avg views ${formatOptional(contentByType.reel?.avgViews)}`}
            />
            <FormatTile
              label="Carousel"
              count={contentByType.carousel?.count}
              detail={`avg reach ${formatOptional(contentByType.carousel?.avgReach)}`}
            />
            <FormatTile
              label="Static"
              count={contentByType.static?.count}
              detail={`avg reach ${formatOptional(contentByType.static?.avgReach)}`}
            />
            <FormatTile
              label="Trial Reels"
              count={contentByType.trialReels?.count}
              detail="excluded from averages"
              muted
            />
          </div>
          <ContentNotes monthKey={monthKey} />
        </div>
      </section>

      <section id="posts" className="sm-panel">
        <div className="sm-panel-head">
          <h2 className="sm-panel-title">Instagram · Пости</h2>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <p className="sm-panel-note">
              Benchmark: Reels ≥ {formatNumber(goalViews || 0)} views ·{' '}
              {activePostTab.posts.length} з {data.posts.length} публікацій
            </p>
            {allPostsUrl ? (
              <a
                href={allPostsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent no-underline hover:text-accent-d"
              >
                Усі публікації
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        </div>
        <div className="sm-panel-body">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Фільтр постів">
              {postTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activePostTab.key === tab.key}
                  onClick={() => setPostFilter(tab.key)}
                  className={`sm-tab ${activePostTab.key === tab.key ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-md border border-line bg-white p-1">
              <ViewToggle active={postView === 'cards'} label="Картки" onClick={() => setPostView('cards')}>
                <LayoutGrid className="h-4 w-4" />
              </ViewToggle>
              <ViewToggle active={postView === 'table'} label="Таблиця" onClick={() => setPostView('table')}>
                <Table2 className="h-4 w-4" />
              </ViewToggle>
            </div>
          </div>
          {postView === 'table' ? (
            <PostsTable posts={activePostTab.posts} onVariantChange={refresh} />
          ) : activePostTab.posts.length ? (
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
              {activePostTab.posts.map((post) => (
                <PostCard key={post.id} post={post} goalViews={goalViews} onVariantChange={refresh} />
              ))}
            </div>
          ) : (
            <p className="sm-card m-0 px-4 py-6 text-center text-sm text-muted">
              Немає публікацій за цим фільтром.
            </p>
          )}
        </div>
      </section>

      <SmmConclusions
        monthKey={monthKey}
        payload={insightsPayload}
        unavailableReason={insightsUnavailableReason}
      />
    </SmmShell>
  )
}

function SmmShell({ selectedMonth, onMonthChange, source, sourceHint = '', children }) {
  return (
    <div className="space-y-7">
      <div className="ui-panel flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <MonthSelector value={selectedMonth} onChange={onMonthChange} />
          <nav className="flex gap-1 overflow-x-auto" aria-label="Розділи SMM">
            {anchors.map((anchor) => (
              <a
                key={anchor.href}
                href={anchor.href}
                className="shrink-0 rounded-button px-3 py-2 text-sm font-semibold text-accent no-underline transition hover:bg-hover-soft hover:text-accent-d"
              >
                {anchor.label}
              </a>
            ))}
          </nav>
        </div>
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted" title={sourceHint || undefined}>
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pos opacity-40" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-pos" />
          </span>
          <Eye className="h-3.5 w-3.5 text-accent" />
          {source || 'Meta Business Suite'}
        </span>
      </div>
      {children}
      <LinkedInPanel monthKey={monthToIsoMonth(selectedMonth)} />
    </div>
  )
}

function KpiCard({ label, value, badge, detail, help = '' }) {
  return (
    <article className="sm-card sm-kpi">
      <p className="sm-label">{label}</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <p className="sm-num text-[30px] leading-none">{value}</p>
        {badge ? <span className={`sm-badge sm-badge-${badge.tone}`}>{badge.text}</span> : null}
      </div>
      <p className="mt-2.5 flex items-center gap-1 text-[13px] leading-5 text-muted">
        <span>{detail}</span>
        {help ? (
          <span title={help} aria-label={help} className="inline-flex shrink-0">
            <Info className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </p>
    </article>
  )
}

function FollowersKpi({ followers = {} }) {
  const net = followers.netFollowers
  const hasNew = Number.isFinite(followers.newFollowers)
  const hasUnfollows = Number.isFinite(followers.unfollows)
  const detail =
    hasNew || hasUnfollows
      ? `${hasNew ? formatNumber(followers.newFollowers) : '—'} new · ${
          hasUnfollows ? formatNumber(followers.unfollows) : '—'
        } unfollows`
      : '— new · — unfollows'

  return (
    <KpiCard
      label="Followers"
      value={formatOptional(followers.value)}
      badge={Number.isFinite(net) ? { text: formatSigned(net), tone: net >= 0 ? 'good' : 'warn' } : null}
      detail={detail}
      help={followers.unavailableReason || ''}
    />
  )
}

function GoalKpi({ goal = {} }) {
  const hasValue = goal.value !== null && goal.value !== undefined

  return (
    <article className="sm-card sm-kpi sm-kpi-goal">
      <p className="sm-label">Monthly goal</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <p className="sm-num text-[30px] leading-none">{hasValue ? `${goal.value}%` : '—'}</p>
        <span className="whitespace-nowrap pb-0.5 text-[13px] text-muted">
          {formatOptional(goal.current)} / {formatOptional(goal.target)}
        </span>
      </div>
      <div className="sm-progress mt-3.5" aria-hidden="true">
        <div style={{ width: `${hasValue ? Math.min(100, Number(goal.value)) : 0}%` }} />
      </div>
      <p className="mt-2.5 text-[13px] text-muted">
        avg Reels views · goal {formatCompact(goal.target)}
      </p>
    </article>
  )
}

function FormatTile({ label, count, detail, muted = false }) {
  return (
    <div className={`sm-stat p-3.5 ${muted ? 'bg-surface-2' : ''}`}>
      <p className="sm-label">{label}</p>
      <p className="sm-num mt-1.5 text-2xl">{formatNumber(count || 0)}</p>
      <p className="mt-1 text-[13px] text-muted">{detail}</p>
    </div>
  )
}

function ViewToggle({ active, label, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`inline-flex h-7 w-7 items-center justify-center rounded transition ${
        active ? 'bg-accent text-white' : 'text-ink3 hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function SmmSkeleton() {
  return (
    <div className="space-y-6">
      {[1, 2, 3].map((panel) => (
        <div key={panel} className="sm-panel">
          <div className="sm-panel-head">
            <div className="h-3 w-40 animate-pulse rounded bg-line2" />
          </div>
          <div className="sm-panel-body">
            <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
              {[1, 2, 3, 4, 5].map((item) => (
                <div key={item} className="h-28 animate-pulse rounded-[10px] bg-line2/70" />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function percentBadge(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null
  const number = Number(value)
  return { text: `${number > 0 ? '+' : number < 0 ? '−' : ''}${Math.abs(number)}%`, tone: number >= 0 ? 'good' : 'warn' }
}

function postsBreakdownLabel(byType = {}) {
  const reels = byType.reel || 0
  return `${reels} ${reels === 1 ? 'Reel' : 'Reels'} · ${byType.carousel || 0} Carousel · ${byType.static || 0} Static`
}

function followersCaption(net) {
  if (!Number.isFinite(net)) return 'net за місяць · Meta не віддала дані'
  if (net > 0) return 'net за місяць · зростає'
  if (net < 0) return 'net за місяць · падає'
  return 'net за місяць · без змін'
}

function reelViewsCaption(deltaPercent) {
  const badge = percentBadge(deltaPercent)
  return badge ? `сер. на рілз · ${badge.text}` : 'сер. на рілз'
}

function toneForNumber(value) {
  if (!Number.isFinite(Number(value)) || value === null) return 'muted'
  return Number(value) >= 0 ? 'good' : 'warn'
}

function formatSigned(value) {
  if (!Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatNumber(Math.abs(value))}`
}

function formatOptional(value) {
  return value === null || value === undefined ? '—' : formatNumber(value)
}

function buildPostTabs(posts) {
  const regularPosts = sortPostsByDateDesc(posts.filter((post) => post.variantTag !== TRIAL))
  const trialPosts = sortPostsByDateDesc(posts.filter((post) => post.variantTag === TRIAL))
  const topBy = (getValue) =>
    regularPosts
      .filter((post) => Number.isFinite(getValue(post)))
      .sort((left, right) => getValue(right) - getValue(left))
      .slice(0, 6)

  return [
    { key: 'latest', label: 'Останні', posts: regularPosts },
    { key: 'top-views', label: 'Топ: Views', posts: topBy((post) => Number(post.views)) },
    { key: 'top-likes', label: 'Топ: Likes', posts: topBy((post) => Number(post.engagement?.likes)) },
    {
      key: 'top-followers',
      label: 'Топ: New followers',
      posts: topBy((post) =>
        post.newFollowers === null || post.newFollowers === undefined ? NaN : Number(post.newFollowers),
      ),
    },
    { key: 'trial', label: 'Пробні', posts: trialPosts },
  ]
}

function sortPostsByDateDesc(posts) {
  return [...posts].sort((left, right) => {
    const leftTime = Date.parse(left.publishedAt || '')
    const rightTime = Date.parse(right.publishedAt || '')

    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime
    }

    return Number(right.views || 0) - Number(left.views || 0)
  })
}
