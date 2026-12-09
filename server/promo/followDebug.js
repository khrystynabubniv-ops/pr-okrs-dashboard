// TEMPORARY: find where Meta reports Instagram follows of the follower campaigns.
// Runs several insights requests that differ in attribution / level / fields and returns every
// action type and result indicator they contain. Once the right field is known, the follows in
// sync.js read it and this file, its route and the page panel are removed.

import { monthRange, parseCampaignName, todayIso } from './calc.js'

const FOLLOW_PATTERN = /follow|підпис|читач/i

const BASE_FIELDS = ['campaign_id', 'campaign_name', 'spend', 'actions', 'conversions', 'results']

export const FOLLOW_PROBES = [
  { key: 'default', label: 'Кампанія · як зараз у дашборді (атрибуція акаунта за замовчуванням)', level: 'campaign', params: {} },
  { key: 'unified', label: 'Кампанія · атрибуція як в Ads Manager (use_unified_attribution_setting)', level: 'campaign', params: { use_unified_attribution_setting: true } },
  { key: '1d_click', label: 'Кампанія · вікно «1 день після кліку»', level: 'campaign', params: { action_attribution_windows: JSON.stringify(['1d_click']) } },
  { key: 'windows', label: 'Кампанія · усі вікна атрибуції окремо', level: 'campaign', params: { action_attribution_windows: JSON.stringify(['1d_click', '7d_click', '28d_click', '1d_view', '1d_ev']) } },
  { key: 'destination', label: 'Кампанія · розбивка дій за місцем призначення (action_destination)', level: 'campaign', params: { use_unified_attribution_setting: true, action_breakdowns: JSON.stringify(['action_type', 'action_destination']) } },
  { key: 'adset', label: 'Набори реклами · атрибуція як в Ads Manager', level: 'adset', params: { use_unified_attribution_setting: true } },
  { key: 'ad', label: 'Оголошення · атрибуція як в Ads Manager', level: 'ad', params: { use_unified_attribution_setting: true } },
  { key: 'extra', label: 'Кампанія · додаткові поля (unique_actions, cost_per_action_type, cost_per_result)', level: 'campaign', params: { use_unified_attribution_setting: true }, fields: ['unique_actions', 'cost_per_action_type', 'cost_per_result'] },
]

const LIST_FIELDS = ['actions', 'conversions', 'unique_actions', 'cost_per_action_type']

function rowName(row, level) {
  if (level === 'adset') return row.adset_name || row.adset_id || ''
  if (level === 'ad') return row.ad_name || row.ad_id || ''
  return row.campaign_name || row.campaign_id || ''
}

// Every metric in a row as { source, type, value, extra }; `extra` keeps attribution windows etc.
export function flattenRow(row) {
  const items = []

  for (const source of LIST_FIELDS) {
    if (!Array.isArray(row[source])) continue
    for (const item of row[source]) {
      const { action_type: type, value, ...rest } = item || {}
      const name = [type, rest.action_destination].filter(Boolean).join(' → ')
      delete rest.action_destination
      items.push({ source, type: name || '', value: String(value ?? ''), extra: rest })
    }
  }

  for (const source of ['results', 'cost_per_result']) {
    if (!Array.isArray(row[source])) continue
    for (const item of row[source]) {
      const values = Array.isArray(item?.values) ? item.values : []
      items.push({
        source,
        type: String(item?.indicator || ''),
        value: values.map((entry) => entry?.value).filter((value) => value !== undefined).join(', '),
        extra: values[0] && Object.keys(values[0]).length > 1 ? values[0] : {},
      })
    }
  }

  return items.map((item) => ({ ...item, follow: FOLLOW_PATTERN.test(item.type) && !/unfollow/i.test(item.type) }))
}

// Meta campaign ids of the follower campaigns in a snapshot (all Meta campaigns if there are none).
export function followerCampaignIds(snapshot) {
  const ads = Object.values(snapshot?.ads || {})
  const subs = ads.filter((ad) => parseCampaignName(ad.campaignName).type === 'subs')
  const list = subs.length ? subs : ads
  return { ids: [...new Set(list.map((ad) => ad.campaignId).filter(Boolean))], onlySubs: subs.length > 0 }
}

export function createFollowDebug({ getMetaAdsConfig, metaUrl, fetchMetaJsonUrl }) {
  async function runProbe(config, probe, range, ids) {
    const fields = [...BASE_FIELDS, ...(probe.fields || [])]
    if (probe.level === 'adset') fields.push('adset_id', 'adset_name')
    if (probe.level === 'ad') fields.push('ad_id', 'ad_name')

    const url = metaUrl(config, `${config.accountId}/insights`, {
      level: probe.level,
      time_range: JSON.stringify(range),
      fields: fields.join(','),
      filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: ids }]),
      limit: 100,
      ...probe.params,
    })

    try {
      const payload = await fetchMetaJsonUrl(config, url, 'Meta не повернула insights.')
      const rows = (Array.isArray(payload.data) ? payload.data : []).map((row) => ({
        name: rowName(row, probe.level),
        spend: row.spend || '',
        items: flattenRow(row),
      }))
      return { key: probe.key, label: probe.label, level: probe.level, params: probe.params, rows }
    } catch (error) {
      return {
        key: probe.key,
        label: probe.label,
        level: probe.level,
        params: probe.params,
        error: error?.metaErrorMessage || error?.message || 'Помилка запиту',
        rows: [],
      }
    }
  }

  async function run(monthKey, snapshot) {
    const config = getMetaAdsConfig()
    const range = monthRange(monthKey, todayIso())
    const { ids, onlySubs } = followerCampaignIds(snapshot)
    if (!range || !ids.length) return { month: monthKey, onlySubs, probes: [] }

    const probes = []
    for (const probe of FOLLOW_PROBES) probes.push(await runProbe(config, probe, range, ids))

    return { month: monthKey, range, onlySubs, campaignIds: ids, ranAt: new Date().toISOString(), probes }
  }

  return { run }
}
