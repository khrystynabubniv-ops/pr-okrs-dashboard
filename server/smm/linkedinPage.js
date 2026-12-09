// LinkedIn company page (organic) -> monthly metrics and feed posts for the SMM page.
//
// Requests verified on 09.12.2026 (see docs/smm-redesign/reference/linkedin-api-test.md):
//   total followers : GET /rest/networkSizes/{ORG}?edgeType=COMPANY_FOLLOWED_BY_MEMBER
//   new followers   : GET /rest/organizationalEntityFollowerStatistics?q=organizationalEntity&...&timeIntervals=(...DAY)
//   page views      : GET /rest/organizationPageStatistics?q=organization&...&timeIntervals=(...MONTH)
//   impressions     : GET /rest/organizationalEntityShareStatistics?q=organizationalEntity&...&timeIntervals=(...DAY)
//   posts           : GET /rest/posts?author={ORG}&q=author  (X-RestLi-Method: FINDER)
// Not verified yet: per-post stats (shares=/ugcPosts= lists), /rest/images and /rest/videos.
// Those are best-effort: a failure leaves the field empty and never fails the month.

import { DEFAULT_LINKEDIN_VERSION, mapLinkedInHttpError } from '../promo/linkedin.js'

const API_BASE = 'https://api.linkedin.com/rest'
const STATS_PAGE_SIZE = 10
const POSTS_PAGE_SIZE = 50
const MAX_PAGES = 20
const POST_STATS_BATCH = 20
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
// Document (PDF carousel) posts: we keep the PDF and the browser draws its first page.
const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024

export function getLinkedInPageConfig(env = process.env) {
  const accessToken = String(env.LINKEDIN_ACCESS_TOKEN || '').trim()
  const organizationId = String(env.LINKEDIN_ORGANIZATION_ID || '')
    .trim()
    .replace(/^urn:li:organization:/, '')

  if (!accessToken || !organizationId) return null

  return {
    accessToken,
    organizationId,
    organizationUrn: `urn:li:organization:${organizationId}`,
    version: String(env.LINKEDIN_API_VERSION || DEFAULT_LINKEDIN_VERSION).trim(),
    timeoutMs: Math.min(120000, Math.max(1000, Number(env.LINKEDIN_TIMEOUT_MS) || 30000)),
  }
}

// ---------- pure helpers (unit-tested) ----------

export const encodeUrn = (urn) => String(urn).replaceAll(':', '%3A')
const restliList = (urns) => `List(${urns.map(encodeUrn).join(',')})`

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
}

// "2026-11" -> { start: 1793491200000, end: 1796083200000 } (UTC, end exclusive)
export function monthTimeRange(monthKey) {
  const [year, month] = String(monthKey).split('-').map(Number)
  return { start: Date.UTC(year, month - 1, 1), end: Date.UTC(year, month, 1) }
}

export function timeIntervalsParam({ start, end }, granularity) {
  return `(timeRange:(start:${start},end:${end}),timeGranularityType:${granularity})`
}

// Sum of organic + paid follower gains over the daily elements of the month.
export function sumFollowerGains(elements = []) {
  let organic = 0
  let paid = 0
  let seen = false

  for (const element of elements) {
    const gains = element?.followerGains
    if (!gains) continue
    seen = true
    organic += toNumber(gains.organicFollowerGain)
    paid += toNumber(gains.paidFollowerGain)
  }

  return seen ? { organic, paid, total: organic + paid } : null
}

// MONTH granularity: take the real month element (LinkedIn also sends an empty one with start = end).
// Unique visitors are only meaningful here: daily uniques do not add up.
export function pageViewsFromMonthElements(elements = []) {
  const element = elements.find((item) => {
    const range = item?.timeRange
    return range && Number(range.start) !== Number(range.end)
  })
  const views = element?.totalPageStatistics?.views?.allPageViews
  if (!views) return { pageViews: null, uniqueVisitors: null }

  return {
    pageViews: hasNumber(views.pageViews) ? Number(views.pageViews) : null,
    uniqueVisitors: hasNumber(views.uniquePageViews) ? Number(views.uniquePageViews) : null,
  }
}

export function sumShareStatistics(elements = []) {
  const totals = { impressions: 0, clicks: 0, likes: 0, comments: 0, shares: 0 }
  let seen = false

  for (const element of elements) {
    const stats = element?.totalShareStatistics
    if (!stats) continue
    seen = true
    totals.impressions += toNumber(stats.impressionCount)
    totals.clicks += toNumber(stats.clickCount)
    totals.likes += toNumber(stats.likeCount)
    totals.comments += toNumber(stats.commentCount)
    totals.shares += toNumber(stats.shareCount)
  }

  return seen ? totals : null
}

// Only posts people saw in the page feed. Ads from Campaign Manager ("dark posts") come back
// from the same endpoint with feedDistribution NONE and/or a DSC ad context.
export function isFeedPost(post) {
  if (!post || typeof post !== 'object') return false
  if (post.lifecycleState && post.lifecycleState !== 'PUBLISHED') return false
  if (post.distribution?.feedDistribution === 'NONE') return false
  if (post.adContext?.isDsc === true || post.adContext?.dscStatus) return false
  return true
}

export function postPublishedAt(post) {
  return Number(post?.publishedAt || post?.createdAt || 0)
}

// "Little text" format of LinkedIn commentary -> plain text.
export function cleanCommentary(text) {
  return String(text || '')
    .replace(/\{hashtag\|\\?#\|([^}]+)\}/g, '#$1')
    .replace(/@\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\()[\]{}@#*_~<>|])/g, '$1')
    .trim()
}

// URN of the post's picture: single image, first image of a multi-image post,
// article thumbnail, or the video (its thumbnail is looked up separately).
export function postMediaUrn(post) {
  const content = post?.content || {}
  return (
    content.media?.id ||
    content.multiImage?.images?.[0]?.id ||
    content.article?.thumbnail ||
    content.carousel?.cards?.[0]?.media?.id ||
    ''
  )
}

export function linkedInPostUrl(urn) {
  return `https://www.linkedin.com/feed/update/${urn}/`
}

export function normalizePost(post) {
  return {
    urn: String(post.id || ''),
    publishedAt: new Date(postPublishedAt(post)).toISOString(),
    text: cleanCommentary(post.commentary),
    mediaUrn: postMediaUrn(post),
    url: linkedInPostUrl(post.id),
  }
}

// Feed posts of the month, newest first. Posts arrive newest first, so paging can stop
// once a page reaches posts older than the month.
export function selectMonthFeedPosts(elements, range) {
  return elements
    .filter((post) => {
      const time = postPublishedAt(post)
      return time >= range.start && time < range.end && isFeedPost(post)
    })
    .sort((left, right) => postPublishedAt(right) - postPublishedAt(left))
    .map(normalizePost)
}

// Per-post lifetime stats keyed by post URN (element has either `share` or `ugcPost`).
export function postStatsByUrn(elements = []) {
  const result = {}
  for (const element of elements) {
    const urn = element?.share || element?.ugcPost
    const stats = element?.totalShareStatistics
    if (!urn || !stats) continue
    result[urn] = {
      impressions: toNumber(stats.impressionCount),
      clicks: toNumber(stats.clickCount),
      likes: toNumber(stats.likeCount),
      comments: toNumber(stats.commentCount),
      reposts: toNumber(stats.shareCount),
    }
  }
  return result
}

export function isFatalLinkedInError(error) {
  return Boolean(error?.linkedinRateLimited || error?.linkedinStatus === 401)
}

// ---------- client ----------

export function createLinkedInPageClient({ createHttpError, fetchImpl = fetch }) {
  async function request(config, path, query = '', { finder = false } = {}) {
    const url = `${API_BASE}/${path}${query ? `?${query}` : ''}`
    const headers = {
      Authorization: `Bearer ${config.accessToken}`,
      'Linkedin-Version': config.version,
      'X-Restli-Protocol-Version': '2.0.0',
      Accept: 'application/json',
    }
    if (finder) headers['X-RestLi-Method'] = 'FINDER'

    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(config.timeoutMs) })
    const body = await response.text()
    if (!response.ok) throw mapPageError(response.status, body)
    return body ? JSON.parse(body) : {}
  }

  // 403 on a page endpoint is about organization roles/scopes, not the ad account.
  function mapPageError(status, body) {
    if (status === 403) {
      const error = createHttpError(
        502,
        'LinkedIn не дає доступу до сторінки компанії. Перевірте, що токен має r_organization_admin і r_organization_social, а його власник — адмін сторінки з LINKEDIN_ORGANIZATION_ID.',
      )
      error.linkedinStatus = 403
      return error
    }
    return mapLinkedInHttpError(status, body, createHttpError)
  }

  // Statistics finders page with start/count (10 per page by default).
  async function pagedStats(config, path, baseQuery) {
    const elements = []
    let start = 0

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const payload = await request(config, path, `${baseQuery}&start=${start}&count=${STATS_PAGE_SIZE}`)
      const batch = payload.elements || []
      elements.push(...batch)
      start += batch.length

      const total = Number(payload.paging?.total)
      if (!batch.length) break
      if (Number.isFinite(total) ? start >= total : batch.length < STATS_PAGE_SIZE) break
    }

    return elements
  }

  async function fetchTotalFollowers(config) {
    const payload = await request(
      config,
      `networkSizes/${encodeUrn(config.organizationUrn)}`,
      'edgeType=COMPANY_FOLLOWED_BY_MEMBER',
    )
    return hasNumber(payload.firstDegreeSize) ? Number(payload.firstDegreeSize) : null
  }

  async function fetchFollowerGains(config, range) {
    const elements = await pagedStats(
      config,
      'organizationalEntityFollowerStatistics',
      `q=organizationalEntity&organizationalEntity=${encodeUrn(config.organizationUrn)}&timeIntervals=${timeIntervalsParam(range, 'DAY')}`,
    )
    return sumFollowerGains(elements)
  }

  async function fetchPageViews(config, range) {
    const payload = await request(
      config,
      'organizationPageStatistics',
      `q=organization&organization=${encodeUrn(config.organizationUrn)}&timeIntervals=${timeIntervalsParam(range, 'MONTH')}`,
    )
    return pageViewsFromMonthElements(payload.elements || [])
  }

  async function fetchShareTotals(config, range) {
    const elements = await pagedStats(
      config,
      'organizationalEntityShareStatistics',
      `q=organizationalEntity&organizationalEntity=${encodeUrn(config.organizationUrn)}&timeIntervals=${timeIntervalsParam(range, 'DAY')}`,
    )
    return sumShareStatistics(elements)
  }

  async function fetchMonthPosts(config, range) {
    const collected = []

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const payload = await request(
        config,
        'posts',
        `author=${encodeUrn(config.organizationUrn)}&q=author&count=${POSTS_PAGE_SIZE}&start=${page * POSTS_PAGE_SIZE}&sortBy=CREATED`,
        { finder: true },
      )
      const batch = payload.elements || []
      collected.push(...batch)

      const oldest = Math.min(...batch.map((post) => postPublishedAt(post) || Infinity))
      if (batch.length < POSTS_PAGE_SIZE || oldest < range.start) break
    }

    return selectMonthFeedPosts(collected, range)
  }

  async function fetchPostStats(config, urns) {
    const stats = {}
    const groups = {
      shares: urns.filter((urn) => urn.startsWith('urn:li:share:')),
      ugcPosts: urns.filter((urn) => urn.startsWith('urn:li:ugcPost:')),
    }

    for (const [param, list] of Object.entries(groups)) {
      for (let index = 0; index < list.length; index += POST_STATS_BATCH) {
        const batch = list.slice(index, index + POST_STATS_BATCH)
        try {
          const payload = await request(
            config,
            'organizationalEntityShareStatistics',
            `q=organizationalEntity&organizationalEntity=${encodeUrn(config.organizationUrn)}&${param}=${restliList(batch)}`,
          )
          Object.assign(stats, postStatsByUrn(payload.elements || []))
        } catch (error) {
          if (isFatalLinkedInError(error)) throw error
        }
      }
    }

    return stats
  }

  // Temporary download URL of an image, video thumbnail or document PDF -> bytes we can keep.
  async function downloadMedia(config, mediaUrn) {
    if (!mediaUrn) return null

    try {
      let downloadUrl = ''
      if (mediaUrn.startsWith('urn:li:image:')) {
        downloadUrl = (await request(config, `images/${encodeUrn(mediaUrn)}`)).downloadUrl || ''
      } else if (mediaUrn.startsWith('urn:li:video:')) {
        downloadUrl = (await request(config, `videos/${encodeUrn(mediaUrn)}`)).thumbnail || ''
      } else if (mediaUrn.startsWith('urn:li:document:')) {
        downloadUrl = (await request(config, `documents/${encodeUrn(mediaUrn)}`)).downloadUrl || ''
      }
      if (!downloadUrl) {
        console.warn(`[smm-linkedin] media ${mediaUrn}: no download URL`)
        return null
      }

      const response = await fetchImpl(downloadUrl, { signal: AbortSignal.timeout(config.timeoutMs) })
      if (!response.ok) {
        console.warn(`[smm-linkedin] media ${mediaUrn}: download ${response.status}`)
        return null
      }
      const isDocument = mediaUrn.startsWith('urn:li:document:')
      const contentType = isDocument
        ? 'application/pdf'
        : response.headers.get('content-type') || 'image/jpeg'
      if (!isDocument && !contentType.startsWith('image/')) return null
      const bytes = Buffer.from(await response.arrayBuffer())
      if (!bytes.length || bytes.length > (isDocument ? MAX_DOCUMENT_BYTES : MAX_IMAGE_BYTES)) {
        console.warn(`[smm-linkedin] media ${mediaUrn}: size ${bytes.length} bytes is out of range`)
        return null
      }
      if (isDocument && bytes.subarray(0, 5).toString() !== '%PDF-') {
        console.warn(`[smm-linkedin] media ${mediaUrn}: not a PDF (${bytes.length} bytes)`)
        return null
      }
      return { contentType, bytes }
    } catch (error) {
      if (isFatalLinkedInError(error)) throw error
      console.warn(`[smm-linkedin] media ${mediaUrn}: ${error.linkedinStatus || ''} ${error.linkedinMessage || error.message}`)
      return null
    }
  }

  // One month: totals that must succeed (followers, page stats, impressions, posts) and
  // best-effort extras (per-post stats, pictures). `hasImage(urn)` skips pictures we already keep.
  async function syncMonth(config, monthKey, { hasImage = async () => false } = {}) {
    const range = monthTimeRange(monthKey)
    const unavailable = {}
    // Fatal (token, rate limit) -> the whole sync fails and old data stays. Anything else only
    // empties that one field, with the reason kept for the tooltip.
    const soft = async (field, load, fallback) => {
      try {
        return await load()
      } catch (error) {
        if (isFatalLinkedInError(error)) throw error
        console.warn(`[smm-linkedin] ${monthKey} ${field}: ${error.linkedinStatus || ''} ${error.linkedinMessage || error.message}`)
        unavailable[field] = error.message || 'LinkedIn не віддав це поле.'
        return fallback
      }
    }

    const [totalFollowers, gains, pageViews, shareTotals, posts] = await Promise.all([
      soft('totalFollowers', () => fetchTotalFollowers(config), null),
      soft('newFollowers', () => fetchFollowerGains(config, range), null),
      soft('pageViews', () => fetchPageViews(config, range), { pageViews: null, uniqueVisitors: null }),
      soft('impressions', () => fetchShareTotals(config, range), null),
      soft('posts', () => fetchMonthPosts(config, range), null),
    ])

    if (Object.keys(unavailable).length === 5) {
      throw createHttpError(502, Object.values(unavailable)[0])
    }

    const monthPosts = posts || []
    const stats = await fetchPostStats(config, monthPosts.map((post) => post.urn))
    const images = {}

    for (const post of monthPosts) {
      if (!post.mediaUrn || (await hasImage(post.mediaUrn))) continue
      const media = await downloadMedia(config, post.mediaUrn)
      if (media) images[post.mediaUrn] = media
    }

    if (pageViews.pageViews !== null && pageViews.uniqueVisitors === null && !unavailable.pageViews) {
      unavailable.uniqueVisitors = 'LinkedIn не повернув uniquePageViews за цей місяць.'
    }

    return {
      month: monthKey,
      totalFollowers,
      newFollowers: gains ? gains.total : null,
      pageViews: pageViews.pageViews,
      uniqueVisitors: pageViews.uniqueVisitors,
      impressions: shareTotals ? shareTotals.impressions : null,
      postsCount: posts ? posts.length : null,
      unavailable,
      posts: monthPosts.map((post) => ({
        ...post,
        ...(stats[post.urn] || {
          impressions: null,
          clicks: null,
          likes: null,
          comments: null,
          reposts: null,
        }),
      })),
      images,
    }
  }

  return { syncMonth }
}
