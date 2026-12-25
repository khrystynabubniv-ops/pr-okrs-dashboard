// Keeps a month's advertising data after the campaigns (or the whole ad account) are gone:
// - mergeSnapshotPart: numbers of finished campaigns are frozen, lost ads are never dropped;
// - createImageArchive: copies of creative images and video covers in our own database.

import { addDays, monthFrozenAt, previousMonthKey, todayIso } from './calc.js'

const FINISHED_STATUS = /^(PAUSED|ARCHIVED|DELETED|COMPLETED|CANCELED|REMOVED)$/
const IMAGE_HOST = /(^|\.)(fbcdn\.net|cdninstagram\.com|facebook\.com|fbsbx\.com|licdn\.com|linkedin\.com)$/i
const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif)$/
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const DOWNLOADS_AT_ONCE = 4

// ---------- numbers ----------

function lastSpendDates(rows, ads) {
  const dates = {}
  rows.forEach((row) => {
    const id = ads[row.adId]?.campaignId
    if (id && Number(row.spend) > 0 && row.date > (dates[id] || '')) dates[id] = row.date
  })
  return dates
}

// previous / fresh: { rows, ads, finished } of one platform for one month.
// `finished` is { campaignId: ISO time its numbers were frozen }.
// statuses: { campaignId: status } as the platform reports them now; a campaign it no longer returns
// has no status and keeps what was saved.
// A finished campaign is frozen after one full day without spend: Meta fills in the last day with a delay.
// A campaign that runs again is read from the platform again.
export function mergeSnapshotPart({ previous, fresh, statuses = {}, today, now }) {
  const savedAds = previous?.ads || {}
  const savedRows = previous?.rows || []
  const finished = { ...(previous?.finished || {}) }

  const savedLast = lastSpendDates(savedRows, savedAds)
  const freshLast = lastSpendDates(fresh.rows, fresh.ads)
  Object.keys(finished).forEach((id) => {
    const runsAgain = statuses[id] && !FINISHED_STATUS.test(statuses[id])
    // Switched on and off again between two syncs: the status alone does not show it.
    const spentMore = (freshLast[id] || '') > (savedLast[id] || '')
    if (runsAgain || spentMore) delete finished[id]
  })

  const freshIds = new Set(fresh.rows.map((row) => row.adId))
  const rowsKept = savedRows.filter((row) => {
    const campaignId = savedAds[row.adId]?.campaignId
    return Boolean(finished[campaignId]) || !freshIds.has(row.adId)
  })
  const rowsTaken = fresh.rows.filter((row) => !finished[fresh.ads[row.adId]?.campaignId])

  const ads = {}
  Object.entries(fresh.ads).forEach(([id, ad]) => {
    if (finished[ad.campaignId]) return
    const saved = savedAds[id]
    // The platform forgot the creative (deleted ad): keep the one we know.
    const lostCreative = saved?.creative?.thumbnailUrl && !ad.creative?.thumbnailUrl
    ads[id] = lostCreative ? { ...ad, creative: saved.creative } : ad
  })
  rowsKept.forEach((row) => {
    if (savedAds[row.adId]) ads[row.adId] = savedAds[row.adId]
  })

  const rows = [...rowsKept, ...rowsTaken]

  const lastDates = lastSpendDates(rows, ads)
  new Set(Object.values(ads).map((ad) => ad.campaignId)).forEach((id) => {
    if (id && !finished[id] && FINISHED_STATUS.test(statuses[id] || '') && (lastDates[id] || '') < addDays(today, -1)) {
      finished[id] = now
    }
  })

  return { rows, ads, finished }
}

// Campaign-level reach: saved numbers for campaigns that are frozen or gone, fresh for the rest.
export function mergeReach({ previous, fresh, finished, freshCampaignIds }) {
  const merged = { ...(fresh || {}) }
  Object.entries(previous || {}).forEach(([id, reach]) => {
    if (finished[id] || !freshCampaignIds.has(id)) merged[id] = reach
  })
  return Object.keys(merged).length ? merged : null
}

// ---------- images ----------

export function imageKey(ad) {
  return String(ad?.creative?.id || ad?.id || '')
}

export function imagePath(platform, key) {
  return `/api/promo/images/${platform}/${encodeURIComponent(key)}`
}

// { contentType, data } or { error: why not }
export async function downloadCreativeImage(url, fetchImpl = fetch) {
  if (!url) return { error: 'no link' }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || !IMAGE_HOST.test(parsed.hostname)) return { error: `host ${parsed.hostname}` }

    const response = await fetchImpl(parsed, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) return { error: `HTTP ${response.status}` }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!IMAGE_TYPE.test(contentType)) return { error: `type ${contentType || 'unknown'}` }

    const data = Buffer.from(await response.arrayBuffer())
    if (!data.length || data.length > MAX_IMAGE_BYTES) return { error: `size ${data.length}` }
    return { contentType, data }
  } catch (error) {
    return { error: error?.name || 'failed' }
  }
}

function snapshotImages(snapshot) {
  const byKey = new Map()
  const add = (platform, ads) =>
    Object.values(ads || {}).forEach((ad) => {
      const key = imageKey(ad)
      if (key) byKey.set(`${platform}:${key}`, { platform, key, ad })
    })
  add('meta', snapshot?.ads)
  add('linkedin', snapshot?.linkedin?.ads)
  return [...byKey.values()]
}

// refreshCreatives(platform, ads) -> { adId: creative } with working links, for when the saved ones expired.
export function createImageArchive({ store, refreshCreatives, download = downloadCreativeImage }) {
  async function saveAll(items) {
    const missed = []
    const queue = [...items]

    async function worker() {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const { platform, key, creative } = item
        const image = await download(creative?.thumbnailUrl)
        if (image.data) await store.saveImage({ platform, key, ...image, fullSize: Boolean(creative.imageUrl) })
        else missed.push({ ...item, error: image.error })
      }
    }

    await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, worker))
    return missed
  }

  // Copies every image of the snapshot we do not have yet. Returns how many are still missing.
  async function archive(snapshot) {
    const stored = await store.listImages()
    const wanted = snapshotImages(snapshot)
      .filter(({ platform, key, ad }) => {
        const saved = stored.get(`${platform}:${key}`)
        // Have only a thumbnail while the full image is available: take the better one.
        return !saved || (!saved.fullSize && Boolean(ad.creative?.imageUrl))
      })
      .map((item) => ({ ...item, creative: item.ad.creative }))
    if (!wanted.length) return 0

    const expired = await saveAll(wanted)
    const missed = []
    for (const platform of new Set(expired.map((item) => item.platform))) {
      const items = expired.filter((item) => item.platform === platform)
      try {
        const creatives = await refreshCreatives(platform, items.map((item) => item.ad))
        missed.push(...(await saveAll(items.map((item) => ({ ...item, creative: creatives[item.ad.id] })))))
      } catch (error) {
        // One platform being down must not stop the other.
        missed.push(...items.map((item) => ({ ...item, error: `refresh: ${error.message}` })))
      }
    }

    const lost = missed.filter((item) => !stored.has(`${item.platform}:${item.key}`))
    if (lost.length) {
      const reasons = {}
      lost.forEach(({ platform, error }) => {
        const reason = `${platform}: ${error}`
        reasons[reason] = (reasons[reason] || 0) + 1
      })
      console.warn(`[promo] ${snapshot.month}: images not saved`, JSON.stringify(reasons))
    }
    return lost.length
  }

  return { archive }
}

// ---------- background job ----------

const HISTORY_MONTHS = 12
const CLOSING_RETRY_MS = 6 * 60 * 60 * 1000 // a finished month until it is closed
const IMAGE_RETRY_MS = 6 * 60 * 60 * 1000

function campaignRefsWithSpend(snapshot) {
  const refs = new Set()
  const collect = (platform, part) =>
    (part?.rows || []).forEach((row) => {
      const id = part.ads?.[row.adId]?.campaignId
      if (id && Number(row.spend) > 0) refs.add(`${platform}:${id}`)
    })
  collect('meta', snapshot)
  collect('linkedin', snapshot?.linkedin)
  return refs
}

// Keeps the database complete without anyone opening the page.
export function createPromoKeeper({ store, archive, syncMonth, canSync, ttlMs, getToday = todayIso }) {
  const imagesDone = new Map() // month -> { fetchedAt, missing, at }
  const savingImages = new Map()
  const refsByMonth = new Map() // month -> { fetchedAt, refs }
  let running = false

  function saveImages(snapshot) {
    const active = savingImages.get(snapshot.month)
    if (active) return active

    const promise = archive
      .archive(snapshot)
      .then((missing) => {
        imagesDone.set(snapshot.month, { fetchedAt: snapshot.fetchedAt, missing, at: Date.now() })
        return missing
      })
      .finally(() => savingImages.delete(snapshot.month))
    savingImages.set(snapshot.month, promise)
    return promise
  }

  // { 'meta:<campaign id>': ['2026-11', '2026-12'] } over all saved months.
  async function campaignMonths() {
    const result = {}
    for (const { month, fetchedAt } of await store.listSnapshotMonths()) {
      if (refsByMonth.get(month)?.fetchedAt !== fetchedAt) {
        refsByMonth.set(month, { fetchedAt, refs: campaignRefsWithSpend(await store.getSnapshot(month)) })
      }
      refsByMonth.get(month).refs.forEach((ref) => (result[ref] = [...(result[ref] || []), month]))
    }
    return result
  }

  async function keepMonth(monthKey, isCurrent) {
    const snapshot = await store.getSnapshot(monthKey)
    const maxAge = isCurrent ? ttlMs() : Math.min(ttlMs(), CLOSING_RETRY_MS)
    const stale =
      !snapshot || (!monthFrozenAt(snapshot, getToday()) && Date.now() - Date.parse(snapshot.fetchedAt) > maxAge)
    if (stale && canSync(monthKey)) {
      await syncMonth(monthKey) // saves the images too
      return
    }

    const done = imagesDone.get(monthKey)
    const upToDate = done && done.fetchedAt === snapshot?.fetchedAt && (!done.missing || Date.now() - done.at < IMAGE_RETRY_MS)
    if (snapshot && !upToDate) await saveImages(snapshot)
  }

  async function run() {
    if (running) return
    running = true
    try {
      let monthKey = getToday().slice(0, 7)
      for (let index = 0; index <= HISTORY_MONTHS; index += 1) {
        try {
          await keepMonth(monthKey, index === 0)
        } catch (error) {
          console.warn(`[promo] keeping ${monthKey}: ${error.message}`)
        }
        monthKey = previousMonthKey(monthKey)
      }
    } finally {
      running = false
    }
  }

  return { run, saveImages, campaignMonths }
}
