import assert from 'node:assert/strict'
import test from 'node:test'
import { createImageArchive, createPromoKeeper, downloadCreativeImage, mergeReach, mergeSnapshotPart } from './archive.js'
import { buildReport, monthFrozenAt } from './calc.js'
import { createLinkedInClient } from './linkedin.js'
import { createPromoSync } from './sync.js'

const ad = (id, campaignId, extra = {}) => ({
  id, campaignId, campaignName: 'vacancies-december-2026', name: 'internship_img_emoji_ua_v1', adsetName: 'internship-poland-december2026', creative: { id: `c${id}`, thumbnailUrl: `https://x.fbcdn.net/${id}` }, ...extra,
})
const row = (adId, date, spend, applies = 0) => ({ adId, date, spend, impressions: 100, clicks: 5, follows: 0, applies })
const merge = (previous, fresh, statuses, today = '2026-12-25') =>
  mergeSnapshotPart({ previous, fresh, statuses, today, now: 'NOW' })

test('a finished campaign is frozen after one full day and keeps its numbers', () => {
  const fresh = { ads: { a: ad('a', '1') }, rows: [row('a', '2026-12-20', 10, 3)] }
  const first = merge(null, fresh, { 1: 'PAUSED' })
  assert.deepEqual(first.finished, { 1: 'NOW' })
  assert.deepEqual(merge(null, fresh, { 1: 'PAUSED' }, '2026-12-21').finished, {})
  assert.deepEqual(merge(null, fresh, { 1: 'ACTIVE' }).finished, {})

  const later = merge(first, { ...fresh, rows: [row('a', '2026-12-20', 10, 9)] }, { 1: 'PAUSED' })
  assert.equal(later.rows.length, 1)
  assert.equal(later.rows[0].applies, 3)
})

test('a campaign that runs again is read again, even when it was paused in between', () => {
  const saved = { ads: { a: ad('a', '1') }, rows: [row('a', '2026-12-10', 10)], finished: { 1: 'OLD' } }
  const fresh = { ads: { a: ad('a', '1') }, rows: [row('a', '2026-12-10', 10), row('a', '2026-12-24', 5)] }
  assert.equal(merge(saved, fresh, { 1: 'ACTIVE' }).rows.length, 2)
  const paused = merge(saved, fresh, { 1: 'PAUSED' })
  assert.equal(paused.rows.length, 2)
  assert.deepEqual(paused.finished, {})
})

test('ads and creatives the platform no longer returns are kept', () => {
  const saved = { ads: { a: ad('a', '1'), b: ad('b', '1') }, rows: [row('a', '2026-12-10', 10), row('b', '2026-12-10', 7)] }
  assert.equal(merge(saved, { ads: {}, rows: [] }, {}).rows.length, 2)

  const merged = merge(saved, { ads: { a: ad('a', '1', { creative: { thumbnailUrl: '' } }) }, rows: [row('a', '2026-12-10', 12)] }, {})
  assert.deepEqual(merged.rows.map((item) => [item.adId, item.spend]).sort(), [['a', 12], ['b', 7]])
  assert.equal(merged.ads.a.creative.id, 'ca')
})

test('reach is kept for frozen and lost campaigns', () => {
  assert.deepEqual(
    mergeReach({ previous: { 1: 10, 2: 20, 3: 30 }, fresh: { 1: 11, 2: 22 }, finished: { 2: 'x' }, freshCampaignIds: new Set(['1', '2']) }),
    { 1: 11, 2: 20, 3: 30 },
  )
})

test('monthFrozenAt', () => {
  assert.equal(monthFrozenAt({ month: '2026-11', fetchedAt: '2026-12-05T10:00:00Z' }, '2026-12-25'), '2026-12-05T10:00:00Z')
  assert.equal(monthFrozenAt({ month: '2026-11', fetchedAt: '2026-11-28T10:00:00Z' }, '2026-12-25'), '')
  assert.equal(monthFrozenAt({ month: '2026-12', fetchedAt: '2026-12-25T10:00:00Z' }, '2026-12-25'), '')
  assert.equal(monthFrozenAt({ month: '2026-12', fetchedAt: 'x', frozenAt: 'F' }, '2026-12-25'), 'F')
})

test('a frozen month is never asked from Meta again', async () => {
  const saved = { month: '2026-10', fetchedAt: '2026-11-02T10:00:00Z', frozenAt: '2026-11-02T10:00:00Z', rows: [] }
  const sync = createPromoSync({
    store: { getSnapshot: async () => saved },
    getMetaAdsConfig: () => assert.fail('Meta must not be called'),
    createHttpError: (status, message) => new Error(message),
  })
  assert.equal(await sync.syncMonth('2026-10'), saved)
})

function memoryStore(images = new Map()) {
  return {
    images,
    listImages: async () => new Map([...images].map(([key, image]) => [key, { fullSize: image.fullSize }])),
    saveImage: async ({ platform, key, ...image }) => images.set(`${platform}:${key}`, image),
  }
}

test('images are saved once; expired Meta links are renewed', async () => {
  const store = memoryStore()
  const calls = []
  const archive = createImageArchive({
    store,
    refreshCreatives: async (_platform, ads) => Object.fromEntries(ads.map((item) => [item.id, { thumbnailUrl: 'fresh', imageUrl: 'fresh' }])),
    download: async (url) => (calls.push(url), !url || url.endsWith('/a') || url.endsWith('/l') ? { error: 'HTTP 403' } : { contentType: 'image/png', data: Buffer.from('x') }),
  })
  const snapshot = {
    ads: { a: ad('a', '1'), b: ad('b', '1') },
    linkedin: { ads: { l: { id: 'l', creative: { thumbnailUrl: 'https://media.licdn.com/l' } } } },
  }
  assert.equal(await archive.archive(snapshot), 0)
  assert.deepEqual([...store.images.keys()].sort(), ['linkedin:l', 'meta:ca', 'meta:cb'])
  const count = calls.length
  assert.equal(await archive.archive(snapshot), 0)
  assert.equal(calls.length, count)
})

test('one platform failing to renew links does not stop the other', async () => {
  const store = memoryStore()
  const archive = createImageArchive({
    store,
    refreshCreatives: async (platform, ads) => {
      if (platform === 'linkedin') throw new Error('токен')
      return Object.fromEntries(ads.map((item) => [item.id, { thumbnailUrl: 'fresh' }]))
    },
    download: async (url) => (url === 'fresh' ? { contentType: 'image/png', data: Buffer.from('x') } : { error: 'HTTP 403' }),
  })
  const missing = await archive.archive({
    month: '2026-11', ads: { a: ad('a', '1') }, linkedin: { ads: { l: { id: 'l', creative: { thumbnailUrl: '' } } } },
  })
  assert.equal(missing, 1)
  assert.deepEqual([...store.images.keys()], ['meta:ca'])
})

test('LinkedIn thumbnails can be asked again', async () => {
  const client = createLinkedInClient({
    createHttpError: (status, message) => new Error(message),
    fetchImpl: async () => new Response(JSON.stringify({ metadata: { assetURL: 'https://media.licdn.com/new.jpg' } })),
  })
  const config = { accessToken: 't', accountId: '1', version: '202611', timeoutMs: 1000 }
  assert.deepEqual(await client.refreshThumbnails(config, ['900']), { 900: { thumbnailUrl: 'https://media.licdn.com/new.jpg' } })
})

test('only images from the ad platforms are downloaded', async () => {
  const answer = (type) => async () => new Response('x', { headers: { 'content-type': type } })
  assert.equal((await downloadCreativeImage('https://evil.example/a.png', answer('image/png'))).error, 'host evil.example')
  assert.equal((await downloadCreativeImage('https://a.fbcdn.net/a', answer('text/html'))).error, 'type text/html')
  assert.equal((await downloadCreativeImage('https://a.fbcdn.net/a', answer('image/jpeg'))).contentType, 'image/jpeg')
})

test('the background job refreshes, closes and fills in months', async () => {
  const today = new Date().toISOString().slice(0, 7)
  const saved = { [today]: { month: today, fetchedAt: new Date().toISOString(), rows: [row('a', `${today}-01`, 1)], ads: { a: ad('a', '1') } } }
  const synced = []
  const archived = []
  const keeper = createPromoKeeper({
    store: {
      getSnapshot: async (month) => saved[month] || null,
      listSnapshotMonths: async () => Object.values(saved).map(({ month, fetchedAt }) => ({ month, fetchedAt })),
    },
    archive: { archive: async (snapshot) => (archived.push(snapshot.month), 0) },
    syncMonth: async (month) => {
      synced.push(month)
      saved[month] = { month, fetchedAt: new Date().toISOString(), frozenAt: 'F', rows: [], ads: {} }
    },
    canSync: () => true,
    ttlMs: () => 86400000,
  })
  await keeper.run()
  assert.equal(synced.length, 12)
  assert.ok(!synced.includes(today))
  assert.ok(archived.includes(today))
  await keeper.run()
  assert.equal(synced.length, 12)
  assert.deepEqual(await keeper.campaignMonths(), { 'meta:1': [today] })
})

test('Ashby applies are added to Meta ones; LinkedIn spend stays out of the cost', () => {
  const snapshot = {
    month: '2026-12', currency: 'USD', fetchedAt: '2026-12-25T09:00:00Z', appliesTracked: true,
    ads: { a: ad('a', '1') }, rows: [row('a', '2026-12-10', 100, 10)],
    linkedin: { ads: { l: { campaignId: '9', campaignName: 'UNI | Вакансія | Data Analyst | 12.2026', name: 'LI' } }, rows: [row('l', '2026-12-10', 500)] },
  }
  const report = buildReport({
    snapshot, today: '2026-12-25', ashbyApplies: { internship: 15, 'data analyst': 4 },
    campaignMonths: { 'meta:1': ['2026-11', '2026-12'], 'linkedin:9': ['2026-12'] },
  })
  const [internship, analyst] = report.vacancies
  assert.deepEqual([internship.metaApplies, internship.ashbyApplies, internship.applies, internship.costPerApply], [10, 15, 25, 4])
  assert.deepEqual([analyst.metaApplies, analyst.applies, analyst.costPerApply], [null, 4, null])
  assert.deepEqual([report.kpis.applies, report.kpis.costPerApply, report.kpis.ashbyApplies], [29, 4, 19])
  assert.deepEqual(internship.spanMonths, ['2026-11', '2026-12'])
  assert.deepEqual(analyst.spanMonths, [])
  assert.equal(buildReport({ snapshot, today: '2026-12-25' }).vacancies[1].applies, null)
})
