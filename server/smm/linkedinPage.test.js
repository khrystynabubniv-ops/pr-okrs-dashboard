import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanCommentary,
  createLinkedInPageClient,
  getLinkedInPageConfig,
  isFeedPost,
  monthTimeRange,
  pageViewsFromMonthElements,
  postMediaUrn,
  selectMonthFeedPosts,
  sumFollowerGains,
  sumShareStatistics,
  timeIntervalsParam,
} from './linkedinPage.js'

const createHttpError = (status, message) => Object.assign(new Error(message), { status })
const NOV = monthTimeRange('2026-11')
const day = (n) => Date.UTC(2026, 10, n, 10)

test('getLinkedInPageConfig needs token and organization id', () => {
  assert.equal(getLinkedInPageConfig({ LINKEDIN_ACCESS_TOKEN: 't' }), null)
  const config = getLinkedInPageConfig({
    LINKEDIN_ACCESS_TOKEN: 't',
    LINKEDIN_ORGANIZATION_ID: 'urn:li:organization:71226745',
  })
  assert.equal(config.organizationUrn, 'urn:li:organization:71226745')
  assert.equal(config.version, '202611')
})

test('monthTimeRange matches the verified November request', () => {
  assert.deepEqual(NOV, { start: 1793491200000, end: 1796083200000 })
  assert.equal(
    timeIntervalsParam(NOV, 'DAY'),
    '(timeRange:(start:1793491200000,end:1796083200000),timeGranularityType:DAY)',
  )
  assert.deepEqual(monthTimeRange('2026-12'), { start: 1796083200000, end: Date.UTC(2027, 0, 1) })
})

test('sumFollowerGains adds organic and paid gains over all days', () => {
  assert.deepEqual(
    sumFollowerGains([
      { followerGains: { organicFollowerGain: 5, paidFollowerGain: 1 } },
      { followerGains: { organicFollowerGain: 7, paidFollowerGain: 0 } },
      { followerGains: { organicFollowerGain: 0 } },
    ]),
    { organic: 12, paid: 1, total: 13 },
  )
  assert.equal(sumFollowerGains([]), null)
})

test('pageViewsFromMonthElements skips the empty start=end element', () => {
  const result = pageViewsFromMonthElements([
    { timeRange: { start: NOV.end, end: NOV.end }, totalPageStatistics: { views: { allPageViews: { pageViews: 0 } } } },
    {
      timeRange: { start: NOV.start, end: NOV.end },
      totalPageStatistics: { views: { allPageViews: { pageViews: 4496, uniquePageViews: 1891 } } },
    },
  ])
  assert.deepEqual(result, { pageViews: 4496, uniqueVisitors: 1891 })

  const noUnique = pageViewsFromMonthElements([
    { timeRange: NOV, totalPageStatistics: { views: { allPageViews: { pageViews: 10 } } } },
  ])
  assert.deepEqual(noUnique, { pageViews: 10, uniqueVisitors: null })
})

test('sumShareStatistics sums daily impressions', () => {
  assert.equal(
    sumShareStatistics([
      { totalShareStatistics: { impressionCount: 100, clickCount: 3 } },
      { totalShareStatistics: { impressionCount: 50 } },
    ]).impressions,
    150,
  )
})

test('isFeedPost drops Campaign Manager dark posts and drafts', () => {
  assert.equal(isFeedPost({ lifecycleState: 'PUBLISHED', distribution: { feedDistribution: 'MAIN_FEED' } }), true)
  assert.equal(isFeedPost({ lifecycleState: 'PUBLISHED', distribution: { feedDistribution: 'NONE' } }), false)
  assert.equal(isFeedPost({ lifecycleState: 'DRAFT', distribution: { feedDistribution: 'MAIN_FEED' } }), false)
  assert.equal(isFeedPost({ lifecycleState: 'PUBLISHED', adContext: { isDsc: true } }), false)
})

test('selectMonthFeedPosts keeps only feed posts of the month, newest first', () => {
  const feed = { lifecycleState: 'PUBLISHED', distribution: { feedDistribution: 'MAIN_FEED' } }
  const dark = { lifecycleState: 'PUBLISHED', distribution: { feedDistribution: 'NONE' } }
  const posts = selectMonthFeedPosts(
    [
      { id: 'urn:li:share:1', publishedAt: day(4), commentary: 'Перший', ...feed },
      { id: 'urn:li:share:2', publishedAt: day(6), ...dark },
      { id: 'urn:li:ugcPost:3', publishedAt: day(25), commentary: 'Другий', ...feed },
      { id: 'urn:li:share:4', publishedAt: Date.UTC(2026, 9, 30), ...feed },
    ],
    NOV,
  )
  assert.deepEqual(posts.map((post) => post.urn), ['urn:li:ugcPost:3', 'urn:li:share:1'])
  assert.equal(posts[0].url, 'https://www.linkedin.com/feed/update/urn:li:ugcPost:3/')
})

test('cleanCommentary and postMediaUrn', () => {
  assert.equal(
    cleanCommentary('Привіт @[Universe Group](urn:li:organization:1) {hashtag|\\#|hiring} \\(тест\\)'),
    'Привіт Universe Group #hiring (тест)',
  )
  assert.equal(postMediaUrn({ content: { media: { id: 'urn:li:image:A' } } }), 'urn:li:image:A')
  assert.equal(postMediaUrn({ content: { multiImage: { images: [{ id: 'urn:li:image:B' }] } } }), 'urn:li:image:B')
  assert.equal(postMediaUrn({}), '')
})

// Fake LinkedIn API: routes by path, statistics finders page by start/count like the real one.
function fakeLinkedIn({ failPath = '', mediaUrn = 'urn:li:image:A' } = {}) {
  const calls = []
  const dailyGains = Array.from({ length: 25 }, () => ({
    followerGains: { organicFollowerGain: 2, paidFollowerGain: 1 },
  }))
  const dailyShares = Array.from({ length: 12 }, () => ({ totalShareStatistics: { impressionCount: 10 } }))
  const page = (all, url) => {
    const start = Number(url.searchParams.get('start') || 0)
    const count = Number(url.searchParams.get('count') || 10)
    return { elements: all.slice(start, start + count), paging: { start, count, total: all.length } }
  }
  const json = (body, status = 200) => ({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
    headers: { get: () => 'image/jpeg' },
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  })

  const fetchImpl = async (rawUrl) => {
    const url = new URL(rawUrl)
    const path = url.pathname.replace('/rest/', '')
    calls.push(path + url.search)
    if (failPath && path.startsWith(failPath)) return json({ message: 'boom' }, 500)
    if (url.hostname === 'media.example' && url.pathname.endsWith('.pdf')) {
      return { ...json({}), arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7 fake').buffer }
    }
    if (url.hostname === 'media.example') return json({})
    if (path.startsWith('networkSizes')) return json({ firstDegreeSize: 14348 })
    if (path === 'organizationalEntityFollowerStatistics') return json(page(dailyGains, url))
    if (path === 'organizationPageStatistics') {
      return json({
        elements: [
          { timeRange: NOV, totalPageStatistics: { views: { allPageViews: { pageViews: 4496, uniquePageViews: 1891 } } } },
        ],
      })
    }
    if (path === 'organizationalEntityShareStatistics') {
      if (url.search.includes('shares=') || url.search.includes('ugcPosts=')) {
        return json({
          elements: [
            { share: 'urn:li:share:1', totalShareStatistics: { impressionCount: 4120, clickCount: 310, likeCount: 86, commentCount: 7, shareCount: 5 } },
          ],
        })
      }
      return json(page(dailyShares, url))
    }
    if (path === 'posts') {
      return json({
        elements: [
          {
            id: 'urn:li:share:1',
            publishedAt: day(25),
            commentary: 'Пост',
            lifecycleState: 'PUBLISHED',
            distribution: { feedDistribution: 'MAIN_FEED' },
            content: { media: { id: mediaUrn } },
          },
          { id: 'urn:li:share:2', publishedAt: day(6), lifecycleState: 'PUBLISHED', distribution: { feedDistribution: 'NONE' } },
        ],
      })
    }
    if (path.startsWith('images/')) return json({ downloadUrl: 'https://media.example/a.jpg' })
    if (path.startsWith('documents/')) return json({ downloadUrl: 'https://media.example/doc.pdf' })
    return json({ message: `unexpected ${path}` }, 404)
  }

  return { fetchImpl, calls }
}

const config = getLinkedInPageConfig({ LINKEDIN_ACCESS_TOKEN: 't', LINKEDIN_ORGANIZATION_ID: '71226745' })

test('syncMonth pages through daily stats and aggregates the month', async () => {
  const api = fakeLinkedIn()
  const client = createLinkedInPageClient({ createHttpError, fetchImpl: api.fetchImpl })
  const month = await client.syncMonth(config, '2026-11')

  assert.equal(api.calls.filter((call) => call.startsWith('organizationalEntityFollowerStatistics')).length, 3)
  assert.equal(month.newFollowers, 75)
  assert.equal(month.totalFollowers, 14348)
  assert.equal(month.pageViews, 4496)
  assert.equal(month.uniqueVisitors, 1891)
  assert.equal(month.impressions, 120)
  assert.equal(month.postsCount, 1)
  assert.deepEqual(
    { impressions: month.posts[0].impressions, reposts: month.posts[0].reposts },
    { impressions: 4120, reposts: 5 },
  )
  assert.ok(month.images['urn:li:image:A'])
})

test('syncMonth keeps the month when one metric fails', async () => {
  const api = fakeLinkedIn({ failPath: 'organizationPageStatistics' })
  const client = createLinkedInPageClient({ createHttpError, fetchImpl: api.fetchImpl })
  const month = await client.syncMonth(config, '2026-11')

  assert.equal(month.pageViews, null)
  assert.equal(month.uniqueVisitors, null)
  assert.ok(month.unavailable.pageViews)
  assert.equal(month.newFollowers, 75)
})

test('syncMonth fails as a whole on an expired token', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => '{}' })
  const client = createLinkedInPageClient({ createHttpError, fetchImpl })
  await assert.rejects(() => client.syncMonth(config, '2026-11'), /токен/)
})

test('syncMonth keeps the PDF of a document (carousel) post', async () => {
  const api = fakeLinkedIn({ mediaUrn: 'urn:li:document:D1' })
  const client = createLinkedInPageClient({ createHttpError, fetchImpl: api.fetchImpl })
  const month = await client.syncMonth(config, '2026-11')

  assert.equal(month.posts[0].mediaUrn, 'urn:li:document:D1')
  assert.equal(month.images['urn:li:document:D1']?.contentType, 'application/pdf')
  assert.ok(api.calls.some((call) => call.startsWith('documents/urn%3Ali%3Adocument%3AD1')))
})
