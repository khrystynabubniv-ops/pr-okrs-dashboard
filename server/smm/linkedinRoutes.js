// /api/smm/linkedin*: LinkedIn company page block of the SMM page.
// Data is served from Postgres; a live month (current, or the previous one for the first days
// of the next month) is re-synced at most once a day, in the background. If LinkedIn fails, the
// last saved data is shown with its date and the error (yellow banner on the page).

import { createLinkedInPageClient, getLinkedInPageConfig } from './linkedinPage.js'
import { createLinkedInPageStore } from './linkedinStore.js'

const LIVE_MONTH_GRACE_DAYS = 7
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

export function registerSmmLinkedInRoutes(app, { asyncHandler, createHttpError, requireAuth, fetchImpl }) {
  const client = createLinkedInPageClient({ createHttpError, fetchImpl })
  const store = createLinkedInPageStore()
  const inFlight = new Map()
  const lastErrors = new Map()

  const ttlMs = () => (Number(process.env.SMM_LINKEDIN_TTL_HOURS) || 24) * 60 * 60 * 1000

  function parseMonth(value) {
    const month = String(value || '').trim()
    if (!MONTH_PATTERN.test(month)) throw createHttpError(400, 'Передайте month у форматі YYYY-MM.')
    return month
  }

  function isLiveMonth(monthKey) {
    const [year, month] = monthKey.split('-').map(Number)
    const start = Date.UTC(year, month - 1, 1)
    const graceEnd = Date.UTC(year, month, 1) + LIVE_MONTH_GRACE_DAYS * 24 * 60 * 60 * 1000
    return Date.now() >= start && Date.now() < graceEnd
  }

  function isFutureMonth(monthKey) {
    const [year, month] = monthKey.split('-').map(Number)
    return Date.now() < Date.UTC(year, month - 1, 1)
  }

  function syncMonth(monthKey) {
    if (inFlight.has(monthKey)) return inFlight.get(monthKey)

    const config = getLinkedInPageConfig()
    const promise = (async () => {
      try {
        const data = await client.syncMonth(config, monthKey, { hasImage: store.hasImage })
        await store.saveMonth(data)
        lastErrors.delete(monthKey)
        console.info(`[smm-linkedin] ${monthKey} synced: ${data.posts.length} posts, ${Object.keys(data.images || {}).length} new media, unavailable: ${Object.keys(data.unavailable).join(', ') || 'none'}`)
      } catch (error) {
        console.error(`[smm-linkedin] ${monthKey} sync failed: ${error.linkedinStatus || ''} ${error.linkedinMessage || error.message}`)
        lastErrors.set(monthKey, { message: error.message, at: Date.now() })
        throw error
      } finally {
        inFlight.delete(monthKey)
      }
    })()

    inFlight.set(monthKey, promise)
    return promise
  }

  function recentlyFailed(monthKey) {
    const failure = lastErrors.get(monthKey)
    return Boolean(failure && Date.now() - failure.at < RETRY_AFTER_FAILURE_MS)
  }

  function present(monthKey, month, comment) {
    const failure = lastErrors.get(monthKey)
    const syncedAt = month?.syncedAt || ''
    return {
      configured: true,
      month: monthKey,
      syncedAt,
      syncing: inFlight.has(monthKey),
      staleReason:
        failure && (!syncedAt || failure.at > Date.parse(syncedAt)) ? failure.message : '',
      metrics: month
        ? {
            posts: month.postsCount,
            newFollowers: month.newFollowers,
            totalFollowers: month.totalFollowers,
            pageViews: month.pageViews,
            uniqueVisitors: month.uniqueVisitors,
            impressions: month.impressions,
            unavailable: month.unavailable || {},
          }
        : null,
      posts: (month?.posts || []).map((post) => ({
        ...post,
        imageUrl: post.mediaUrn
          ? `/api/smm/linkedin/image?urn=${encodeURIComponent(post.mediaUrn)}`
          : '',
        imageKind: post.mediaUrn?.startsWith('urn:li:document:') ? 'pdf' : 'image',
      })),
      comment: comment || null,
    }
  }

  app.get('/api/smm/linkedin', asyncHandler(async (request, response) => {
    const monthKey = parseMonth(request.query.month)
    const comment = await store.getComment(monthKey)

    if (!getLinkedInPageConfig()) {
      response.json({
        configured: false,
        month: monthKey,
        message: 'LinkedIn не підключений: додайте LINKEDIN_ACCESS_TOKEN і LINKEDIN_ORGANIZATION_ID у Railway Variables.',
        comment,
      })
      return
    }

    let month = await store.getMonth(monthKey)

    if (!isFutureMonth(monthKey)) {
      if (!month && !recentlyFailed(monthKey)) {
        await syncMonth(monthKey).catch(() => {}) // the error is surfaced as staleReason
        month = await store.getMonth(monthKey)
      } else if (
        month &&
        isLiveMonth(monthKey) &&
        Date.now() - Date.parse(month.syncedAt) > ttlMs() &&
        !recentlyFailed(monthKey)
      ) {
        syncMonth(monthKey).catch(() => {})
      }
    }

    response.json(present(monthKey, month, comment))
  }))

  app.post('/api/smm/linkedin/sync', requireAuth, asyncHandler(async (request, response) => {
    const monthKey = parseMonth(request.body?.month)
    if (!getLinkedInPageConfig()) throw createHttpError(503, 'LinkedIn не підключений.')

    await syncMonth(monthKey).catch(() => {})
    response.json(present(monthKey, await store.getMonth(monthKey), await store.getComment(monthKey)))
  }))

  app.get('/api/smm/linkedin/image', asyncHandler(async (request, response) => {
    const urn = String(request.query.urn || '')
    if (!/^urn:li:(image|video|document):/.test(urn)) throw createHttpError(400, 'Невірний urn картинки.')

    const image = await store.getImage(urn)
    if (!image) {
      response.status(404).end() // not stored yet: the card shows its placeholder
      return
    }

    response.set('Content-Type', image.contentType)
    response.set('Cache-Control', 'private, max-age=86400')
    response.send(image.bytes)
  }))

  app.put('/api/smm/linkedin/comment', requireAuth, asyncHandler(async (request, response) => {
    const monthKey = parseMonth(request.body?.month)
    const text = String(request.body?.text || '').trim().slice(0, 4000)
    response.json({ month: monthKey, comment: await store.saveComment(monthKey, text, request.user?.id) })
  }))
}
