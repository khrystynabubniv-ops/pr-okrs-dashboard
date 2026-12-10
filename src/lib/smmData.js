import { MONTHS } from '../constants'
import { apiRequest } from './api'

const monthStats = {
  'Лютий 2026': {
    followers: 12870,
    netFollowers: 218,
    newFollowers: 332,
    unfollows: 114,
    avgReelViews: 12100,
    reelViewsDelta: 5,
    shares: 820,
    sharesDelta: 7,
  },
  'Березень 2026': {
    followers: 13240,
    netFollowers: 370,
    newFollowers: 503,
    unfollows: 133,
    avgReelViews: 13800,
    reelViewsDelta: 14,
    shares: 1010,
    sharesDelta: 23,
  },
  'Квітень 2026': {
    followers: 13695,
    netFollowers: 455,
    newFollowers: 620,
    unfollows: 165,
    avgReelViews: 14900,
    reelViewsDelta: 8,
    shares: 1240,
    sharesDelta: 23,
  },
  'Травень 2026': {
    followers: 14380,
    netFollowers: 685,
    newFollowers: 842,
    unfollows: 157,
    avgReelViews: 16800,
    reelViewsDelta: 13,
    shares: 1480,
    sharesDelta: 19,
  },
  'Червень 2026': {
    followers: 14892,
    netFollowers: 512,
    newFollowers: 711,
    unfollows: 199,
    avgReelViews: 15300,
    reelViewsDelta: -9,
    shares: 1390,
    sharesDelta: -6,
  },
  'Липень 2026': {
    followers: 15420,
    netFollowers: 528,
    newFollowers: 704,
    unfollows: 176,
    avgReelViews: 18200,
    reelViewsDelta: 19,
    shares: 1710,
    sharesDelta: 23,
  },
}

const MOCK_TARGET = 16000

const monthlyTrends = {
  followers: [13290, 13660, 14115, 14517, 15003, 15420],
  reelViews: [12100, 13800, 14900, 15600, 17100, 18200],
}

const posts = [
  {
    id: 'post_001',
    type: 'reel',
    publishedAt: '2026-07-10',
    caption: 'Демо: рілз про команду',
    views: 21400,
    reach: 16800,
    engagement: { likes: 840, comments: 22, shares: 148, saves: 302 },
    newFollowers: 57,
    avgWatchTimeSeconds: 16.2,
  },
  {
    id: 'post_002',
    type: 'carousel',
    publishedAt: '2026-07-08',
    caption: 'Демо: каруселька з івенту',
    views: 9800,
    reach: 6400,
    engagement: { likes: 610, comments: 12, shares: 94, saves: 266 },
    newFollowers: 29,
  },
  {
    id: 'post_003',
    type: 'reel',
    publishedAt: '2026-07-05',
    caption: 'Демо: рілз-рубрика',
    views: 12300,
    reach: 9800,
    engagement: { likes: 540, comments: 9, shares: 88, saves: 210 },
    newFollowers: 34,
    avgWatchTimeSeconds: 14.2,
  },
  {
    id: 'post_004',
    type: 'static',
    publishedAt: '2026-07-02',
    caption: 'Демо: анонс',
    views: 4200,
    reach: 2100,
    engagement: { likes: 188, comments: 0, shares: 18, saves: 36 },
    newFollowers: null,
    newFollowersUnavailableReason: 'Meta Media Insights не повернула follows для цього поста.',
  },
  {
    id: 'post_005',
    type: 'reel',
    publishedAt: '2026-07-12',
    caption: 'Демо: пробний рілз',
    views: 8600,
    reach: 7900,
    engagement: { likes: 120, comments: 3, shares: 11, saves: 14 },
    newFollowers: 4,
    avgWatchTimeSeconds: 6.4,
    variantTag: 'Пробний',
  },
  {
    id: 'post_006',
    type: 'reel',
    publishedAt: '2026-07-15',
    caption: 'Демо: рілз нижче цілі',
    views: 9100,
    reach: 7400,
    engagement: { likes: 312, comments: 5, shares: 41, saves: 58 },
    newFollowers: 12,
    avgWatchTimeSeconds: 7.1,
  },
]

// Демо-дані для ?previewState=mock — та сама форма, що й у /api/smm/data.
export function getSmmMonthData(month) {
  const stats = monthStats[month] || monthStats['Липень 2026']
  const monthKey = monthToIsoMonth(month) || '2026-07'
  const goalProgress = Math.min(100, Math.round((stats.avgReelViews / MOCK_TARGET) * 100))
  const realPosts = posts.filter((post) => post.variantTag !== 'Пробний')
  const byType = (type) => realPosts.filter((post) => post.type === type)
  const average = (items, field) =>
    items.length ? Math.round(items.reduce((sum, item) => sum + item[field], 0) / items.length) : null
  const ranked = [...realPosts].sort((left, right) => right.views - left.views)

  return {
    month,
    monthKey,
    source: 'Meta Business Suite (demo)',
    targets: { reelViews: MOCK_TARGET, postReelViews: MOCK_TARGET },
    kpis: {
      followers: {
        value: stats.followers,
        netFollowers: stats.netFollowers,
        newFollowers: stats.newFollowers,
        unfollows: stats.unfollows,
        unavailableReason: '',
      },
      averageReelViews: { value: stats.avgReelViews, deltaPercent: stats.reelViewsDelta },
      postsPerMonth: {
        value: realPosts.length,
        trial: posts.length - realPosts.length,
        byType: {
          reel: byType('reel').length,
          carousel: byType('carousel').length,
          static: byType('static').length,
        },
      },
      shares: { value: stats.shares, deltaPercent: -3 },
      goalProgress: { value: goalProgress, current: stats.avgReelViews, target: MOCK_TARGET },
    },
    trends: [
      {
        key: 'followers',
        title: 'Followers',
        metricLabel: 'Followers на кінець місяця',
        unit: '',
        data: monthlyTrends.followers.map((value, index) => mockMonthPoint(monthKey, index, value)),
      },
      {
        key: 'reelViews',
        title: 'Avg Reels views',
        metricLabel: 'Avg Reels views',
        unit: '',
        target: MOCK_TARGET,
        data: monthlyTrends.reelViews.map((value, index) => mockMonthPoint(monthKey, index, value)),
      },
    ],
    contentByType: {
      reel: { count: byType('reel').length, avgViews: average(byType('reel'), 'views') },
      carousel: { count: byType('carousel').length, avgReach: average(byType('carousel'), 'reach') },
      static: { count: byType('static').length, avgReach: average(byType('static'), 'reach') },
      trialReels: { count: posts.length - realPosts.length },
    },
    posts: posts.map((post, index) => ({
      thumbnailUrl: null,
      permalink: '',
      variantTag: null,
      collabOwner: index === 1 ? 'partner.brand' : '',
      missingMetrics: index === 1 ? ['views', 'reach', 'shares', 'saves', 'newFollowers', 'avgWatchTime'] : [],
      ...post,
      engagement: {
        ...post.engagement,
        total:
          post.engagement.likes + post.engagement.comments + post.engagement.shares + post.engagement.saves,
      },
      tag:
        post.id === ranked[0]?.id ? 'Найкращий' : post.id === ranked.at(-1)?.id ? 'Найгірший' : null,
      benchmark: post.type === 'reel' ? mockBenchmark(post.views) : null,
    })),
    meta: { isEmptyMonth: false, profileUrl: '' },
  }
}

export function buildSmmInsightsPayload(data) {
  if (!data) return null
  if (data.meta?.isEmptyMonth) return null

  const analysisPosts = (data.posts || []).filter((post) => post.variantTag !== 'Пробний')
  if (!analysisPosts.length) return null

  return {
    month: data.month,
    targets: data.targets,
    kpis: data.kpis,
    trends: data.trends,
    contentByType: data.contentByType,
    topPosts: analysisPosts.filter((post) => post.tag === 'Найкращий').map(compactPostForAi),
    weakestPosts: analysisPosts.filter((post) => post.tag === 'Найгірший').map(compactPostForAi),
    latestPosts: analysisPosts.slice(0, 6).map(compactPostForAi),
  }
}

export async function setSmmPostVariantOverride(postId, override) {
  return apiRequest('/api/smm/post-overrides', {
    method: 'PATCH',
    body: JSON.stringify({ postId, override }),
  })
}

export function monthToIsoMonth(month) {
  const index = MONTHS.indexOf(month)
  if (index === -1) return ''
  return `2026-${String(index + 1).padStart(2, '0')}`
}

export function formatNumber(value) {
  return new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(value)
}

export function formatDecimal(value) {
  return new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 }).format(value)
}

function mockMonthPoint(monthKey, index, value) {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 - (5 - index), 15))
  const label = date.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' })

  return {
    axisLabel: date.toLocaleDateString('uk-UA', { month: 'short', timeZone: 'UTC' }).replace('.', ''),
    week: label.charAt(0).toUpperCase() + label.slice(1).replace(/\s*р\.?$/, ''),
    value,
  }
}

function mockBenchmark(views) {
  if (views >= MOCK_TARGET) return { status: 'green', label: 'Goal met' }
  if (views >= MOCK_TARGET * 0.67) {
    return { status: 'yellow', label: `Below goal ${Math.round((1 - views / MOCK_TARGET) * 100)}%` }
  }
  return { status: 'red', label: 'Far below goal' }
}

function compactPostForAi(post) {
  return {
    id: post.id,
    type: post.type,
    publishedAt: post.publishedAt,
    views: post.views,
    reach: post.reach,
    benchmark: post.benchmark,
    likes: post.engagement?.likes,
    comments: post.engagement?.comments,
    shares: post.engagement?.shares,
    saves: post.engagement?.saves,
    newFollowers: post.newFollowers,
    avgWatchTimeSeconds: post.avgWatchTimeSeconds,
    tag: post.tag,
  }
}
