import assert from 'node:assert/strict'
import test from 'node:test'
import { applyTotals, buildReport, labelCreatives, tracksApplies } from './calc.js'
import { createPromoSync, parseInsightRow } from './sync.js'

const APPLY = ['submit_application_website']
const VAC = 'vacancies-leads-december-2026'
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)

// The shape Meta really returns: one application under three action types and two lists.
const insightRow = (adId, applies, extra = {}) => ({
  date_start: '2026-12-10',
  ad_id: adId,
  spend: '10',
  impressions: '1000',
  inline_link_clicks: '20',
  actions: [{ action_type: 'offsite_conversion.fb_pixel_custom', value: String(applies) }],
  conversions: [
    { action_type: 'submit_application_total', value: String(applies) },
    { action_type: 'submit_application_website', value: String(applies) },
  ],
  ...extra,
})

const row = (adId, spend, applies, extra = {}) => ({
  adId, date: '2026-12-10', spend, impressions: 1000, clicks: 20, follows: 0, applies, ...extra,
})

const december = {
  month: '2026-12',
  currency: 'USD',
  fetchedAt: '2026-12-25T09:00:00.000Z',
  appliesTracked: true,
  ads: {
    p1: { campaignId: 'v', campaignName: VAC, name: 'internship_img_emoji_ua_v1', adsetName: 'internship-poland-december2026' },
    p2: { campaignId: 'v', campaignName: VAC, name: 'internship_img_team_ua_v1', adsetName: 'internship-poland-december2026' },
    s1: { campaignId: 'v', campaignName: VAC, name: 'internship_img_emoji_ua_v1', adsetName: 'internship-spain-december2026' },
    m1: { campaignId: 'v', campaignName: VAC, name: 'ai-motion-designer_img_ai-tools_ua_v1', adsetName: 'ai-motion-designer-link-no-cv-december2026' },
    aw: { campaignId: 'a', campaignName: 'marketing-awareness_2026-12', name: 'brand' },
    late: { campaignId: 'a', campaignName: 'marketing-awareness_2026-12', name: 'brand 2' },
    fo: { campaignId: 'f', campaignName: 'Instagram New Follows', name: 'reel' },
  },
  rows: [
    row('p1', 100, 40), row('p1', 30, 9, { date: '2026-12-11' }), row('p2', 44, 22), row('s1', 108, 4), row('m1', 216, 49),
    row('aw', 107, 3), row('fo', 512, 0),
    row('late', 0, 1, { impressions: 0, clicks: 0 }),
  ],
  linkedin: {
    status: 'ok',
    ads: {
      l1: { campaignId: 'l', campaignName: 'UNI | Вакансія | Internship | 12.2026', name: 'LI' },
      l2: { campaignId: 'l2', campaignName: 'UNI | Вакансія | Data Analyst | 12.2026', name: 'LI only' },
    },
    rows: [row('l1', 1000, undefined), row('l2', 500, undefined)],
  },
}
const build = (snapshot, typeFilter = 'vac', extra = {}) =>
  buildReport({ snapshot, typeFilter, today: '2026-12-25', linkedinConfigured: true, ...extra })

test('parseInsightRow counts an application once, whatever types and lists repeat it', () => {
  assert.equal(parseInsightRow(insightRow('1', 7), [], APPLY).applies, 7)
  assert.equal(parseInsightRow(insightRow('1', 7), [], [...APPLY, 'submit_application_total', 'offsite_conversion.fb_pixel_custom']).applies, 7)
  assert.equal(parseInsightRow({ ...insightRow('1', 7), conversions: undefined }, [], APPLY).applies, 0)
  assert.equal(parseInsightRow(insightRow('1', 7), []).applies, 0)
})

test('applies add up: creative -> ad set -> vacancy -> total', () => {
  const report = build(december)
  const internship = report.vacancies.find((vacancy) => vacancy.key === 'internship')
  const meta = internship.platforms.find((block) => block.platform === 'meta')
  const sum = (list) => list.reduce((total, item) => total + (item.applies || 0), 0)

  assert.deepEqual(meta.tests.map((arm) => [arm.key, arm.applies]), [['geo:poland', 71], ['geo:spain', 4]])
  assert.equal(sum(meta.creatives), 75)
  assert.equal(meta.applies, 75)
  assert.equal(internship.applies, 75)
  assert.equal(internship.appliesSource, 'meta')
  assert.equal(sum(report.vacancies), 124)
  assert.equal(report.kpis.applies, 124)
  assert.equal(report.kpis.byPlatform.meta.applies, 124)
  assert.equal(report.byType.find((item) => item.type === 'vac').applies, 124)
  assert.equal(report.kpis.vacanciesMissingApplies, 0)
})

test('LinkedIn has no applies and its spend never gets into the cost per apply', () => {
  const report = build(december)
  const internship = report.vacancies.find((vacancy) => vacancy.key === 'internship')
  const linkedin = internship.platforms.find((block) => block.platform === 'linkedin')

  assert.equal(internship.spend, 282 + 1000) // the spend tile still shows both platforms
  close(internship.costPerApply, 282 / 75)
  assert.equal(linkedin.applies, null)
  assert.equal(linkedin.costPerApply, null)
  assert.equal(linkedin.creatives[0].applies, null)
  close(report.kpis.costPerApply, 498 / 124)
  assert.equal(report.kpis.byPlatform.linkedin.applies, null)
  close(report.byType.find((item) => item.type === 'vac').costPerApply, 498 / 124)

  const only = report.vacancies.find((vacancy) => vacancy.key === 'data analyst')
  assert.equal(only.applies, null)
  assert.equal(only.costPerApply, null)
})

test('subscribers and awareness neither show applies nor change the CPA', () => {
  const all = build(december, 'all')
  assert.equal(all.kpis.applies, 124)
  close(all.kpis.costPerApply, 498 / 124)
  assert.equal(all.kpis.byPlatform.meta.applies, 124)

  for (const type of ['aw', 'subs']) {
    const report = build(december, type)
    assert.equal(report.otherCampaigns.length, 1)
    assert.equal(report.otherCampaigns[0].applies, undefined)
    // An ad without spend and impressions is not added to the campaign because of a late apply.
    assert.equal(report.otherCampaigns[0].creatives.length, 1)
    assert.equal(report.otherCampaigns[0].creatives[0].applies, undefined)
    assert.equal(report.byType[0].applies, undefined)
    assert.equal(report.kpis.costPerApply, undefined)
  }
})

test('a tracked month ignores typed-in applies; an earlier month keeps them', () => {
  const typed = { applies: { internship: 10 } }
  assert.equal(build(december, 'vac', typed).vacancies.find((item) => item.key === 'internship').applies, 75)

  const { appliesTracked: _drop, ...untracked } = december
  void _drop
  const november = { ...untracked, month: '2026-11' }
  const report = build(november, 'vac', typed)
  const internship = report.vacancies.find((vacancy) => vacancy.key === 'internship')

  assert.equal(report.appliesTracked, false)
  assert.equal(internship.appliesSource, 'manual')
  assert.equal(internship.applies, 10)
  assert.equal(internship.costPerApply, internship.spend / 10)
  assert.equal(report.kpis.applies, 10)
  assert.equal(report.kpis.vacanciesMissingApplies, 2)
  assert.equal(internship.platforms[0].applies, undefined)
  assert.equal(internship.platforms[0].creatives[0].applies, undefined)
})

test('zero applies: 0 applies and no cost, not a division by zero', () => {
  const report = build({ ...december, rows: december.rows.map((item) => ({ ...item, applies: 0 })) })
  assert.equal(report.kpis.applies, 0)
  assert.equal(report.kpis.costPerApply, null)
  assert.ok(report.vacancies.every((vacancy) => vacancy.costPerApply === null))
  assert.deepEqual(applyTotals([]), {})
})

test('automatic applies start in December 2026', () => {
  assert.deepEqual(['2025-12', '2026-11', '2026-12', '2027-01'].map(tracksApplies), [false, false, true, true])
})

async function runSync(monthKey, { rejectConversions = false } = {}) {
  const raw = [
    { ...insightRow('1', 5), ad_name: 'a', campaign_id: 'c' },
    { ...insightRow('2', 2, { spend: '0', impressions: '0' }), ad_name: 'b', campaign_id: 'c' },
    { ...insightRow('3', 0, { spend: '0', impressions: '0' }), ad_name: 'c', campaign_id: 'c' },
  ]
  const sync = createPromoSync({
    getMetaAdsConfig: () => ({ accountId: 'act_1', followActionTypes: [], applyActionTypes: APPLY }),
    metaUrl: (_config, path, params) => ({ path, params }),
    fetchMetaJsonUrl: async (_config, { path, params }) => {
      if (!path.endsWith('/insights')) return {}
      if (params.level !== 'ad') return { data: [] }
      if (rejectConversions && params.fields.split(',').includes('conversions')) {
        throw Object.assign(new Error('x'), { metaErrorCode: 100, metaErrorMessage: 'conversions is not valid for fields' })
      }
      return { data: raw }
    },
    createHttpError: (status, message) => Object.assign(new Error(message), { status }),
    store: { getSnapshot: async () => null, saveSnapshot: async (month, payload) => ({ ...payload, month }) },
  })
  return sync.syncMonth(monthKey)
}

test('sync keeps rows that only have applies and marks tracked months', async () => {
  const snapshot = await runSync('2026-12')
  assert.deepEqual(snapshot.rows.map((item) => [item.adId, item.applies]), [['1', 5], ['2', 2]])
  assert.equal(snapshot.appliesTracked, true)
  assert.equal('appliesTracked' in (await runSync('2026-11')), false)
})

test('without the conversions field the month is not marked as tracked', async () => {
  assert.equal((await runSync('2026-12', { rejectConversions: true })).appliesTracked, false)
})

test('labels go by applies and only judge ads that got a real budget', () => {
  const item = (spend, applies, ctr) => ({ spend, applies, ctr, impressions: 5000 })
  const labels = (...items) => labelCreatives(items).map((entry) => entry.label)

  // The real "Poland" test: the second ad has a lower CTR, but its applies cost the same.
  assert.deepEqual(labels(item(132, 50, 2.3), item(83.44, 31, 1.7), item(2.8, 2, 2.9), item(3, 0, 0.1)), ['leader', '', '', ''])
  // Not the biggest spender but the most applies.
  assert.deepEqual(labels(item(100, 10, 3), item(60, 30, 1)), ['weak', 'leader'])
  assert.deepEqual(labels(item(50, 20, 1), item(12, 0, 5), item(9.9, 0, 1)), ['leader', 'weak', ''])
  // $12 is less than two average applies here: too early to judge.
  assert.deepEqual(labels(item(100, 10, 1), item(12, 0, 1)), ['leader', ''])
  assert.deepEqual(labels(item(50, 0, 2), item(20, 0, 1)), ['', ''])
  // One lucky apply for $1.85 does not make a leader.
  assert.deepEqual(labels(item(21.24, 0, 1), item(1.85, 1, 2)), ['', ''])
  // LinkedIn does not report applies: budget and CTR as before.
  assert.deepEqual(labels(item(100, null, 3), item(20, null, 1)), ['leader', 'weak'])
})
