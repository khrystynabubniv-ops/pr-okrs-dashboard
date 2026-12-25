// Meta Ads -> Postgres snapshot for one month.
//
// Meta calls per sync (kept low on purpose, see the rate-limit commit):
//   1. insights level=ad, time_increment=1   (paged)
//   2. insights level=campaign, whole month  (campaign-level reach is not additive over days)
//   3. ad details + creatives via ?ids=...   (50 ads per call)
//   4. square image variants via adimages    (optional, failures are ignored)
//   5. video lengths via ?ids=...            (optional, failures are ignored)
//   6. campaign statuses via ?ids=...        (optional, failures are ignored)
//
// What is already saved is never lost: finished campaigns are frozen, ads Meta no longer returns stay,
// and the first complete sync after the month ended closes the whole month (see archive.js).

import { mergeReach, mergeSnapshotPart } from './archive.js'
import { MONTH_GRACE_DAYS, monthFrozenAt, monthRange, todayIso, tracksApplies } from './calc.js'
import { createLinkedInClient, getLinkedInConfig } from './linkedin.js'

const INSIGHT_FIELDS = [
  'campaign_id',
  'campaign_name',
  'adset_id',
  'adset_name',
  'ad_id',
  'ad_name',
  'spend',
  'impressions',
  'reach',
  'inline_link_clicks',
  'clicks',
  'actions',
  'account_currency',
]
// Instagram follows of a profile-visit campaign ("Читачі в Instagram") are not in `actions`: Ads Manager
// shows them under "Результати", which the API gives as `results` (and sometimes `conversions`).
const RESULT_INSIGHT_FIELDS = ['results']
const CONVERSION_INSIGHT_FIELDS = ['conversions']
const VIDEO_INSIGHT_FIELDS = [
  'video_p25_watched_actions',
  'video_thruplay_watched_actions',
  'video_play_actions',
]
const CREATIVE_FIELDS = 'id,thumbnail_url,image_url,body,title,object_type,video_id,asset_feed_spec'
// Image hashes of every placement variant (feed square, stories 9:16, ...): used to show the square one.
const CREATIVE_IMAGE_FIELDS = `${CREATIVE_FIELDS},image_hash,object_story_spec`
const IDS_PER_CALL = 50
const HASHES_PER_CALL = 50
// Feed ratios are 4:5 (portrait) to 1.91:1; the closest to 1:1 wins.
const MIN_FEED_RATIO = 0.75
const MAX_FEED_RATIO = 2
const INVALID_FIELD_PATTERN =
  /nonexisting field|not valid for fields|unknown field|is not a valid|invalid.*(field|metric)/i

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function sumActions(list, types) {
  if (!Array.isArray(list)) return 0
  return list
    .filter((item) => !types || types.includes(item.action_type))
    .reduce((sum, item) => sum + toNumber(item.value), 0)
}

function chunk(list, size) {
  const chunks = []
  for (let index = 0; index < list.length; index += size) chunks.push(list.slice(index, index + size))
  return chunks
}

function isFeedRule(rule) {
  const spec = rule?.customization_spec || {}
  const positions = [
    ...(spec.facebook_positions || []),
    ...(spec.instagram_positions || []),
  ]
  return !positions.length || positions.some((position) => /feed|explore|profile/i.test(position))
}

// All image hashes of a creative; the ones a feed placement uses come first.
export function creativeImageHashes(creative = {}) {
  const feed = creative.asset_feed_spec || {}
  const images = Array.isArray(feed.images) ? feed.images : []
  const rules = Array.isArray(feed.asset_customization_rules) ? feed.asset_customization_rules : []
  const feedLabels = new Set(
    rules.filter(isFeedRule).map((rule) => rule.image_label?.name).filter(Boolean),
  )
  const labelled = images.filter((image) =>
    (image.adlabels || []).some((label) => feedLabels.has(label?.name)),
  )
  const story = creative.object_story_spec || {}

  return [
    ...labelled.map((image) => image.hash),
    creative.image_hash,
    story.link_data?.image_hash,
    story.photo_data?.image_hash,
    ...images.map((image) => image.hash),
  ]
    .map((hash) => String(hash || ''))
    .filter((hash, index, all) => hash && all.indexOf(hash) === index)
}

// images: { hash: { url, width, height } }, hashes in preference order -> the URL of the most square
// full-size image. A feed ratio (4:5 … 1.91:1) is preferred; otherwise any full image beats Meta's
// thumbnail, which is a cropped 600×600 square.
export function pickSquareImage(hashes, imagesByHash) {
  let best = null

  hashes.forEach((hash, order) => {
    const image = imagesByHash[hash]
    const width = toNumber(image?.width)
    const height = toNumber(image?.height)
    if (!image?.url || !width || !height) return

    const ratio = width / height
    const outside = ratio < MIN_FEED_RATIO || ratio > MAX_FEED_RATIO
    const distance = Math.abs(Math.log(ratio)) + (outside ? 10 : 0)
    if (!best || distance < best.distance - 0.01 || (Math.abs(distance - best.distance) <= 0.01 && order < best.order)) {
      best = { url: image.url, distance, order }
    }
  })

  return best ? best.url : ''
}

export function normalizeCreative(creative = {}) {
  const feed = creative.asset_feed_spec || {}
  const hasVideo = Boolean(creative.video_id) || (Array.isArray(feed.videos) && feed.videos.length > 0)
  const kind = hasVideo ? 'video' : /multi|carousel/i.test(creative.object_type || '') ? 'carousel' : 'photo'
  const imageUrl = creative.image_url || ''

  return {
    id: creative.id || '',
    kind,
    objectType: creative.object_type || '',
    videoId: creative.video_id || feed.videos?.[0]?.video_id || '',
    body: creative.body || feed.bodies?.[0]?.text || '',
    title: creative.title || feed.titles?.[0]?.text || '',
    thumbnailUrl: kind === 'photo' ? imageUrl || creative.thumbnail_url || '' : creative.thumbnail_url || imageUrl,
    imageUrl,
    imageHashes: kind === 'photo' ? creativeImageHashes(creative) : [],
    durationSec: 0,
  }
}

// A follow: one of the configured types, or any action type that names a follow (but not an unfollow).
export function isFollowAction(type, followActionTypes = []) {
  const value = String(type || '')
  if (followActionTypes.includes(value)) return true
  return /follow/i.test(value) && !/unfollow/i.test(value)
}

// `results`: [{ indicator: 'actions:…follow…', values: [{ value: '6' }] }] (Ads Manager "Результати").
function sumResultFollows(results, followActionTypes) {
  if (!Array.isArray(results)) return 0

  return results
    .filter((item) => {
      const indicator = String(item?.indicator || '').replace(/^[a-z_]+:/i, '')
      return isFollowAction(indicator, followActionTypes)
    })
    .reduce((sum, item) => {
      const values = Array.isArray(item.values) ? item.values : [item]
      return sum + values.reduce((total, entry) => total + toNumber(entry?.value), 0)
    }, 0)
}

function sumFollows(row, followActionTypes) {
  const pick = (list) =>
    Array.isArray(list) ? list.filter((item) => isFollowAction(item.action_type, followActionTypes)) : []
  // The same follow can be reported in several lists: take the largest number, never the sum.
  return Math.max(
    sumActions(pick(row.actions)),
    sumActions(pick(row.conversions)),
    sumResultFollows(row.results, followActionTypes),
  )
}

// Applies: one application is reported under several action types (total, website, pixel) and lists,
// so take the largest number, never the sum.
function countApplies(row, applyActionTypes = []) {
  return Math.max(
    0,
    ...applyActionTypes.flatMap((type) => [sumActions(row.conversions, [type]), sumActions(row.actions, [type])]),
  )
}

export function parseInsightRow(row, followActionTypes, applyActionTypes) {
  return {
    date: row.date_start,
    adId: String(row.ad_id),
    spend: toNumber(row.spend),
    impressions: toNumber(row.impressions),
    reach: toNumber(row.reach),
    clicks: toNumber(row.inline_link_clicks), // link clicks, not all clicks
    follows: sumFollows(row, followActionTypes),
    applies: countApplies(row, applyActionTypes),
    views3s: sumActions(row.actions, ['video_view']),
    thruplays: sumActions(row.video_thruplay_watched_actions),
    plays: sumActions(row.video_play_actions),
  }
}

export function mapAdsError(error, { createHttpError }) {
  if (!error || (!error.metaErrorMessage && !error.metaRateLimited)) return error
  if (error.metaRateLimited || error.metaErrorCode === 190) return error

  const message = error.metaErrorMessage || ''

  if (
    error.metaErrorCode === 10 ||
    error.metaErrorCode === 200 ||
    /ads_read|ads_management|permission/i.test(message)
  ) {
    return createHttpError(
      502,
      'Токен Meta не має доступу до рекламного кабінету (ads_read). Згенеруйте токен із дозволом ads_read і перевірте, що користувач токена має доступ до кабінету з META_AD_ACCOUNT_ID.',
    )
  }

  if (error.metaErrorCode === 100 && /ad account|object with id|does not exist/i.test(message)) {
    return createHttpError(
      502,
      'Meta не бачить цей рекламний кабінет. Перевірте META_AD_ACCOUNT_ID (формат act_XXXX) і доступи токена.',
    )
  }

  return createHttpError(502, `Meta Ads API: ${message}`)
}

export function createPromoSync({
  getMetaAdsConfig,
  metaUrl,
  fetchMetaJsonUrl,
  createHttpError,
  store,
}) {
  const inflight = new Map()
  const lastErrors = new Map()
  const linkedinClient = createLinkedInClient({ createHttpError })

  async function fetchPaged(config, firstUrl, message) {
    const rows = []
    const maxPages = Math.max(1, Math.min(100, Number(process.env.META_PROMO_MAX_PAGES) || 40))
    let url = firstUrl
    let page = 0

    while (url && page < maxPages) {
      page += 1
      const payload = await fetchMetaJsonUrl(config, url, message)
      if (Array.isArray(payload.data)) rows.push(...payload.data)
      url = payload.paging?.next ? new URL(payload.paging.next) : null
    }

    return rows
  }

  async function fetchDailyInsights(config, range) {
    const params = {
      level: 'ad',
      time_increment: 1,
      time_range: JSON.stringify(range),
      limit: 500,
    }
    const build = (fields) => metaUrl(config, `${config.accountId}/insights`, { ...params, fields: fields.join(',') })
    const message = 'Meta Ads не повернув insights.'

    // An unsupported optional field must not take the whole report down: drop optional fields one by one.
    const attempts = [
      { name: 'results+conversions+video', fields: [...INSIGHT_FIELDS, ...RESULT_INSIGHT_FIELDS, ...CONVERSION_INSIGHT_FIELDS, ...VIDEO_INSIGHT_FIELDS], videoMetrics: true },
      { name: 'results+video', fields: [...INSIGHT_FIELDS, ...RESULT_INSIGHT_FIELDS, ...VIDEO_INSIGHT_FIELDS], videoMetrics: true },
      { name: 'conversions+video', fields: [...INSIGHT_FIELDS, ...CONVERSION_INSIGHT_FIELDS, ...VIDEO_INSIGHT_FIELDS], videoMetrics: true },
      { name: 'video', fields: [...INSIGHT_FIELDS, ...VIDEO_INSIGHT_FIELDS], videoMetrics: true },
      { name: 'base', fields: INSIGHT_FIELDS, videoMetrics: false },
    ]

    for (let index = 0; index < attempts.length; index += 1) {
      try {
        const rows = await fetchPaged(config, build(attempts[index].fields), message)
        if (index > 0) console.log(`Promo insights: optional fields dropped, used "${attempts[index].name}"`)
        return {
          rows,
          videoMetrics: attempts[index].videoMetrics,
          hasConversions: attempts[index].fields.includes('conversions'),
        }
      } catch (error) {
        const invalidField = error?.metaErrorCode === 100 && INVALID_FIELD_PATTERN.test(error.metaErrorMessage || '')
        if (!invalidField || index === attempts.length - 1) throw error
        console.log(`Promo insights: "${attempts[index].name}" rejected by Meta: ${error.metaErrorMessage}`)
      }
    }
    return { rows: [], videoMetrics: false, hasConversions: false }
  }

  async function fetchCampaignReach(config, range) {
    try {
      const rows = await fetchPaged(
        config,
        metaUrl(config, `${config.accountId}/insights`, {
          level: 'campaign',
          time_range: JSON.stringify(range),
          fields: 'campaign_id,reach',
          limit: 500,
        }),
        'Meta Ads не повернув охоплення кампаній.',
      )
      return Object.fromEntries(rows.map((row) => [String(row.campaign_id), toNumber(row.reach)]))
    } catch (error) {
      if (error?.metaRateLimited) throw error
      return null // optional: falls back to summed daily reach
    }
  }

  async function fetchByIds(config, ids, fields, message) {
    const result = {}

    for (const group of chunk(ids, IDS_PER_CALL)) {
      const payload = await fetchMetaJsonUrl(config, metaUrl(config, '', { ids: group.join(','), fields }), message)
      Object.assign(result, payload)
    }

    return result
  }

  async function fetchAdDetails(config, adIds) {
    const base = 'id,name,status,effective_status,campaign_id,adset_id,created_time'
    const message = 'Meta Ads не повернув креативи.'
    // Most detailed first; an unsupported field (error 100) falls back to a simpler request.
    const variants = [
      `creative.thumbnail_width(600).thumbnail_height(600){${CREATIVE_IMAGE_FIELDS}}`,
      `creative.thumbnail_width(600).thumbnail_height(600){${CREATIVE_FIELDS}}`,
      `creative{${CREATIVE_FIELDS}}`,
    ]

    for (let index = 0; index < variants.length; index += 1) {
      try {
        return await fetchByIds(config, adIds, `${base},${variants[index]}`, message)
      } catch (error) {
        if (error?.metaErrorCode === 100 && index < variants.length - 1) continue
        // 803: some alias does not exist (deleted ad). Names still come from insights.
        if (error?.metaErrorCode === 803) return {}
        throw error
      }
    }
    return {}
  }

  // { hash: { url, width, height } } for the account's ad images. Optional: failures give {}.
  async function fetchImagesByHash(config, hashes) {
    const result = {}

    try {
      for (const group of chunk(hashes, HASHES_PER_CALL)) {
        const rows = await fetchPaged(
          config,
          metaUrl(config, `${config.accountId}/adimages`, {
            hashes: JSON.stringify(group),
            fields: 'hash,url,width,height',
            limit: HASHES_PER_CALL,
          }),
          'Meta не повернула зображення креативів.',
        )
        rows.forEach((row) => {
          if (row?.hash && row.url) result[row.hash] = row
        })
      }
    } catch (error) {
      if (error?.metaRateLimited) throw error
      console.error('Promo: square creative images unavailable:', error?.metaErrorMessage || error?.message)
    }

    return result
  }

  // Shows the square (feed) variant of a placement-customised image ad, so the text on it is readable.
  async function applySquareImages(config, ads) {
    const list = Object.values(ads).filter((ad) => ad.creative.imageHashes?.length)
    const hashes = [...new Set(list.flatMap((ad) => ad.creative.imageHashes))]
    if (!hashes.length) return

    const images = await fetchImagesByHash(config, hashes)
    list.forEach((ad) => {
      const url = pickSquareImage(ad.creative.imageHashes, images)
      if (url) ad.creative = { ...ad.creative, thumbnailUrl: url, imageUrl: url }
    })
  }

  async function fetchVideoLengths(config, videoIds) {
    try {
      const videos = await fetchByIds(config, videoIds, 'length', 'Meta не повернула тривалість відео.')
      return Object.fromEntries(
        Object.entries(videos).map(([id, video]) => [id, Math.round(toNumber(video?.length))]),
      )
    } catch {
      return {} // duration is a nice-to-have
    }
  }

  // { campaignId: status }, 'COMPLETED' once the end date has passed. Optional: a failure freezes nothing.
  async function fetchCampaignStatuses(config, ids) {
    try {
      const campaigns = await fetchByIds(config, ids, 'effective_status,stop_time', 'Meta не повернула статуси кампаній.')
      return Object.fromEntries(
        Object.entries(campaigns).map(([id, campaign]) => {
          const ended = campaign?.stop_time && Date.parse(campaign.stop_time) < Date.now()
          return [id, ended ? 'COMPLETED' : campaign?.effective_status || '']
        }),
      )
    } catch (error) {
      if (error?.metaRateLimited) throw error
      return {}
    }
  }

  // Creatives with working image links for ads whose saved links have expired: { adId: creative }.
  async function refreshCreatives(platform, ads) {
    if (platform === 'linkedin') {
      const linkedinConfig = getLinkedInConfig()
      return linkedinConfig ? linkedinClient.refreshThumbnails(linkedinConfig, ads.map((ad) => ad.id)) : {}
    }

    const config = getMetaAdsConfig()
    const ids = ads.map((ad) => ad.id)
    let details = await fetchAdDetails(config, ids)

    // One deleted ad makes Meta refuse the whole list: ask one by one.
    if (!Object.keys(details).length && ids.length > 1) {
      details = {}
      for (const id of ids) Object.assign(details, await fetchAdDetails(config, [id]))
    }

    const fresh = Object.fromEntries(
      Object.entries(details).map(([id, detail]) => [id, { id, creative: normalizeCreative(detail.creative) }]),
    )
    await applySquareImages(config, fresh)
    return Object.fromEntries(Object.entries(fresh).map(([id, ad]) => [id, ad.creative]))
  }

  // LinkedIn is optional and independent: whatever happens here, the Meta part of the snapshot is saved.
  // On failure the previous LinkedIn data is kept (marked as stale with its own date).
  async function syncLinkedInPart(previous, range, metaCurrency) {
    const config = getLinkedInConfig()
    if (!config) return previous // disconnected later: keep what was collected

    const kept = previous
      ? {
          currency: previous.currency,
          campaigns: previous.campaigns || {},
          ads: previous.ads || {},
          rows: previous.rows || [],
          finished: previous.finished || {},
          asOf: previous.asOf,
        }
      : { campaigns: {}, ads: {}, rows: [] }

    try {
      const data = await linkedinClient.syncLinkedIn(config, range)

      if (data.currency !== metaCurrency) {
        return {
          status: 'error',
          message: `Валюта LinkedIn-кабінету (${data.currency}) відрізняється від Meta (${metaCurrency}): суми не можна об'єднати.`,
          campaigns: kept.campaigns,
          ads: kept.ads,
          rows: kept.rows,
          finished: kept.finished || {},
        }
      }

      const now = new Date().toISOString()
      const statuses = Object.fromEntries(
        Object.entries(data.campaigns).map(([id, campaign]) => [id, campaign.status || '']),
      )
      return {
        status: 'ok',
        asOf: now,
        currency: data.currency,
        campaigns: { ...kept.campaigns, ...data.campaigns },
        ...mergeSnapshotPart({ previous: kept, fresh: data, statuses, today: todayIso(), now }),
      }
    } catch (error) {
      console.error('LinkedIn sync failed:', error.message)
      return { ...kept, status: 'error', message: error.message }
    }
  }

  async function runSync(monthKey) {
    const previous = await store.getSnapshot(monthKey)
    if (monthFrozenAt(previous)) return previous

    const config = getMetaAdsConfig()
    const range = monthRange(monthKey, todayIso())

    if (!range) {
      return store.saveSnapshot(monthKey, {
        currency: 'USD',
        rows: [],
        ads: {},
        campaignReach: null,
        videoMetrics: false,
        ...(tracksApplies(monthKey) ? { appliesTracked: true } : {}),
      })
    }

    try {
      const { rows: rawRows, videoMetrics, hasConversions } = await fetchDailyInsights(config, range)
      if (previous?.appliesTracked && !hasConversions) {
        // Saving zeros over real applies would lose them: keep the saved snapshot.
        throw createHttpError(502, 'Meta тимчасово не віддає заявки (conversions).')
      }
      const freshReach = await fetchCampaignReach(config, range)
      const rows = rawRows
        .map((row) => parseInsightRow(row, config.followActionTypes, config.applyActionTypes))
        // An apply can be attributed to a day when the ad no longer spent anything.
        .filter((row) => row.spend > 0 || row.impressions > 0 || row.applies > 0)

      const ads = {}
      rawRows.forEach((row) => {
        const adId = String(row.ad_id)
        ads[adId] = ads[adId] || {
          id: adId,
          name: row.ad_name || adId,
          campaignId: String(row.campaign_id || ''),
          campaignName: row.campaign_name || '',
          adsetId: String(row.adset_id || ''),
          adsetName: row.adset_name || '',
          status: '',
          effectiveStatus: '',
          createdTime: '',
          creative: normalizeCreative(),
        }
      })

      const adIds = Object.keys(ads)
      const details = adIds.length ? await fetchAdDetails(config, adIds) : {}

      adIds.forEach((adId) => {
        const detail = details[adId]
        if (!detail) return
        ads[adId] = {
          ...ads[adId],
          name: detail.name || ads[adId].name,
          status: detail.status || '',
          effectiveStatus: detail.effective_status || '',
          createdTime: detail.created_time || '',
          creative: normalizeCreative(detail.creative),
        }
      })

      await applySquareImages(config, ads)

      const videoIds = [
        ...new Set(adIds.map((adId) => ads[adId].creative.videoId).filter(Boolean)),
      ]
      if (videoIds.length) {
        const lengths = await fetchVideoLengths(config, videoIds)
        adIds.forEach((adId) => {
          const creative = ads[adId].creative
          if (creative.videoId && lengths[creative.videoId]) creative.durationSec = lengths[creative.videoId]
        })
      }

      const freshCampaignIds = new Set(adIds.map((adId) => ads[adId].campaignId).filter(Boolean))
      const knownCampaignIds = [...new Set([...freshCampaignIds, ...Object.keys(previous?.finished || {})])]
      const statuses = knownCampaignIds.length ? await fetchCampaignStatuses(config, knownCampaignIds) : {}
      const now = new Date().toISOString()
      const merged = mergeSnapshotPart({ previous, fresh: { rows, ads }, statuses, today: todayIso(), now })
      const campaignReach = mergeReach({
        previous: previous?.campaignReach,
        fresh: freshReach,
        finished: merged.finished,
        freshCampaignIds,
      })

      const currency =
        rawRows.find((row) => row.account_currency)?.account_currency || previous?.currency || 'USD'
      const linkedin = await syncLinkedInPart(previous?.linkedin, range, currency)
      // Close the month one full day after its end (Meta fills in the last day with a delay).
      // A part that failed gets a few days to recover first.
      const daysAfter = (Date.parse(todayIso()) - Date.parse(range.until)) / 86400000
      const complete = (!linkedin || linkedin.status === 'ok') && (!tracksApplies(monthKey) || hasConversions)
      const closed = daysAfter > MONTH_GRACE_DAYS || (daysAfter > 1 && complete)

      return await store.saveSnapshot(monthKey, {
        currency,
        ...merged,
        campaignReach,
        videoMetrics: videoMetrics || Boolean(previous?.videoMetrics),
        range,
        ...(closed ? { frozenAt: now } : {}),
        // false: Meta refused the `conversions` field, so zeros would be a lie (applies stay manual).
        ...(tracksApplies(monthKey) ? { appliesTracked: hasConversions } : {}),
        ...(linkedin ? { linkedin } : {}),
      })
    } catch (error) {
      throw mapAdsError(error, { createHttpError })
    }
  }

  // One sync per month at a time: parallel page opens must not multiply Meta calls.
  function syncMonth(monthKey) {
    if (inflight.has(monthKey)) return inflight.get(monthKey)

    const promise = runSync(monthKey)
      .then((snapshot) => {
        lastErrors.delete(monthKey)
        return snapshot
      })
      .catch((error) => {
        lastErrors.set(monthKey, { message: error.message, at: Date.now() })
        throw error
      })
      .finally(() => inflight.delete(monthKey))

    inflight.set(monthKey, promise)
    return promise
  }

  return {
    syncMonth,
    refreshCreatives,
    isSyncing: (monthKey) => inflight.has(monthKey),
    getLastError: (monthKey) => lastErrors.get(monthKey) || null,
  }
}
