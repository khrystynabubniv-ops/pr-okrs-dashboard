import assert from 'node:assert/strict'
import test from 'node:test'
import { commentsInput, splitSentences, validateAnalysis } from './analysis.js'
import { flattenRow } from './followDebug.js'
import { creativeImageHashes, mapAdsError, normalizeCreative, parseInsightRow, pickSquareImage } from './sync.js'

const createHttpError = (status, message) => Object.assign(new Error(message), { status })

test('parseInsightRow counts link clicks and follow actions only', () => {
  const row = parseInsightRow(
    {
      date_start: '2026-11-03',
      ad_id: 12,
      spend: '10.5',
      impressions: '1000',
      clicks: '99',
      inline_link_clicks: '40',
      actions: [
        { action_type: 'follow', value: '7' },
        { action_type: 'link_click', value: '40' },
        { action_type: 'video_view', value: '300' },
      ],
      video_thruplay_watched_actions: [{ action_type: 'video_view', value: '120' }],
    },
    ['follow'],
  )

  assert.equal(row.adId, '12')
  assert.equal(row.clicks, 40)
  assert.equal(row.follows, 7)
  assert.equal(row.views3s, 300)
  assert.equal(row.thruplays, 120)
})

test('normalizeCreative detects video and falls back to asset_feed_spec text', () => {
  const creative = normalizeCreative({
    id: '1',
    thumbnail_url: 'https://x/t.jpg',
    asset_feed_spec: { videos: [{ video_id: '55' }], bodies: [{ text: 'Привіт' }] },
  })

  assert.equal(creative.kind, 'video')
  assert.equal(creative.videoId, '55')
  assert.equal(creative.body, 'Привіт')
})

test('mapAdsError turns permission errors into the ads_read message', () => {
  const error = Object.assign(new Error('x'), {
    metaErrorCode: 200,
    metaErrorMessage: '(#200) Ad account owner has NOT grant ads_read or ads_management permission',
  })
  assert.match(mapAdsError(error, { createHttpError }).message, /ads_read/)

  const expired = Object.assign(new Error('expired'), { metaErrorCode: 190, metaErrorMessage: 'Session has expired' })
  assert.equal(mapAdsError(expired, { createHttpError }), expired)
})

const campaigns = [
  {
    title: 'AI Motion Designer',
    creatives: [
      { adId: '1', platform: 'meta', name: 'A', ctr: 15.7, cpc: 0.2, follows: 0, clicks: 10, label: 'leader' },
    ],
  },
]

test('validateAnalysis drops unknown ad_ids, recomputes metrics and enforces the utm tip', () => {
  const result = validateAnalysis(
    {
      key: [{ title: 'Висновок', points: ['Перше', 'Друге'] }],
      works: [
        {
          kind: 'visual',
          title: 'Людина в дії',
          points: ['CTR вищий'],
          examples: [{ ad_id: '1', metric: 'вигадано' }, { ad_id: '999' }],
        },
      ],
      fails: [{ kind: 'text', title: 'Без прикладів', points: ['x'], examples: [{ ad_id: '999' }] }],
      recs: { brief: ['ТЗ'], scale_stop_retest: [], measure: ['Дивитись CTR'] },
    },
    campaigns,
  )

  assert.deepEqual(result.works[0].examples, [
    { platform: 'meta', ad_id: '1', metric: 'CTR 15.7% · CPC 0.20' },
  ])
  assert.equal(result.fails.length, 0)
  assert.ok(result.recs.measure.some((tip) => tip.includes('utm_content')))
})

test('validateAnalysis rejects an answer with no usable findings', () => {
  assert.throws(() => validateAnalysis({ key: [], works: [], fails: [] }, campaigns))
})

test('validateAnalysis keeps platform: same ad_id on LinkedIn only counts when it exists there', () => {
  const both = [
    {
      title: 'Data Analyst',
      creatives: [
        { adId: '7', platform: 'meta', name: 'M', ctr: 5, cpc: 0.1, follows: 0, clicks: 10, label: 'leader' },
        { adId: '8', platform: 'linkedin', name: 'L', ctr: 0.5, cpc: 2, follows: 0, clicks: 3, label: '' },
      ],
    },
  ]
  const result = validateAnalysis(
    {
      key: [{ title: 'Платформи', text: 'LinkedIn дорожчий' }],
      works: [],
      fails: [
        {
          kind: 'text',
          title: 'LinkedIn клік у 20× дорожчий',
          conclusion: 'Лишаємо для senior',
          examples: [{ platform: 'linkedin', ad_id: '8' }, { platform: 'linkedin', ad_id: '7' }, { ad_id: '7' }],
        },
      ],
      recs: {},
    },
    both,
  )

  assert.deepEqual(
    result.fails[0].examples.map((example) => `${example.platform}:${example.ad_id}`),
    ['linkedin:8', 'meta:7'],
  )
})

test('validateAnalysis turns an old paragraph into bullets and keeps points as they are', () => {
  const result = validateAnalysis(
    {
      key: [
        { title: 'Абзац', text: 'Кампанія зібрала CTR 14.17% при витраті $344.4. Це в 7 разів вище. Далі йде третє.' },
        { title: 'Булети', points: ['Один', 'Два'] },
      ],
      works: [],
      fails: [],
      recs: {},
    },
    campaigns,
  )

  assert.deepEqual(result.key[0].points, [
    'Кампанія зібрала CTR 14.17% при витраті $344.4.',
    'Це в 7 разів вище.',
    'Далі йде третє.',
  ])
  assert.deepEqual(result.key[1].points, ['Один', 'Два'])
  assert.deepEqual(splitSentences('CTR 1.8% при $8.48. Не тестувати.'), ['CTR 1.8% при $8.48.', 'Не тестувати.'])
})

test('commentsInput describes creative and vacancy comments for the AI', () => {
  const campaigns = [
    {
      title: 'AI Motion designer',
      type: 'vac',
      creatives: [{ platform: 'meta', adId: '1', name: 'nov26_motion_v1' }],
    },
  ]
  const comments = commentsInput(
    [
      { platform: 'meta', adId: '1', authorName: 'Anna', createdAt: '2026-12-01T10:00:00Z', text: 'Тайтл незрозумілий' },
      { platform: 'vacancy', adId: '2026-11:ai motion designer', authorName: '', createdAt: '2026-12-01T11:00:00Z', text: 'Гіпотеза 1' },
    ],
    campaigns,
    '2026-11',
  )

  assert.deepEqual(comments, [
    {
      about: 'креатив',
      platform: 'meta',
      ad_id: '1',
      campaign: 'AI Motion designer',
      name: 'nov26_motion_v1',
      author: 'Anna',
      date: '2026-12-01',
      text: 'Тайтл незрозумілий',
    },
    { about: 'вакансія загалом', vacancy: 'AI Motion designer', author: 'Команда', date: '2026-12-01', text: 'Гіпотеза 1' },
  ])
})

test('creativeImageHashes puts feed-placement images first', () => {
  const hashes = creativeImageHashes({
    image_hash: 'main',
    asset_feed_spec: {
      images: [
        { hash: 'story', adlabels: [{ name: 'L_story' }] },
        { hash: 'square', adlabels: [{ name: 'L_feed' }] },
      ],
      asset_customization_rules: [
        { customization_spec: { instagram_positions: ['story'], facebook_positions: ['story'] }, image_label: { name: 'L_story' } },
        { customization_spec: { facebook_positions: ['feed'], instagram_positions: ['stream'] }, image_label: { name: 'L_feed' } },
      ],
    },
  })

  assert.deepEqual(hashes, ['square', 'main', 'story'])
})

test('pickSquareImage takes the most square image, 9:16 only as a last resort', () => {
  const images = {
    story: { url: 'https://x/story.jpg', width: 1080, height: 1920 },
    portrait: { url: 'https://x/portrait.jpg', width: 1080, height: 1350 },
    square: { url: 'https://x/square.jpg', width: 1080, height: 1080 },
  }

  assert.equal(pickSquareImage(['story', 'portrait', 'square'], images), 'https://x/square.jpg')
  assert.equal(pickSquareImage(['story', 'portrait'], images), 'https://x/portrait.jpg')
  assert.equal(pickSquareImage(['story'], images), 'https://x/story.jpg')
  assert.equal(pickSquareImage(['missing'], images), '')
})

test('parseInsightRow counts Instagram follows reported as conversions', () => {
  const row = parseInsightRow(
    {
      date_start: '2026-12-03',
      ad_id: 5,
      spend: '3.25',
      impressions: '900',
      inline_link_clicks: '70',
      actions: [
        { action_type: 'like', value: '2' },
        { action_type: 'onsite_conversion.post_unlike', value: '1' },
      ],
      conversions: [
        { action_type: 'instagram_profile_visit', value: '66' },
        { action_type: 'instagram_profile_follow', value: '6' },
        { action_type: 'instagram_profile_unfollow', value: '1' },
      ],
    },
    ['follow', 'onsite_conversion.follow'],
  )

  assert.equal(row.follows, 6)
})

test('parseInsightRow counts follows from the Ads Manager results field', () => {
  const row = parseInsightRow(
    {
      date_start: '2026-12-03',
      ad_id: 6,
      spend: '3.99',
      impressions: '900',
      inline_link_clicks: '60',
      actions: [{ action_type: 'link_click', value: '60' }],
      results: [
        { indicator: 'actions:instagram_profile_visit', values: [{ value: '63' }] },
        { indicator: 'actions:onsite_conversion.ig_follow', values: [{ value: '6' }] },
      ],
    },
    ['follow'],
  )

  assert.equal(row.follows, 6)
})

test('flattenRow lists actions, windows and results and flags follow-like types', () => {
  const items = flattenRow({
    actions: [
      { action_type: 'link_click', value: '151', '1d_click': '150' },
      { action_type: 'onsite_conversion.ig_follow', value: '6', action_destination: 'instagram_profile' },
    ],
    results: [{ indicator: 'profile_visit_view', values: [{ value: '92' }] }],
  })

  assert.deepEqual(
    items.map((item) => [item.source, item.type, item.value, item.follow]),
    [
      ['actions', 'link_click', '151', false],
      ['actions', 'onsite_conversion.ig_follow → instagram_profile', '6', true],
      ['results', 'profile_visit_view', '92', false],
    ],
  )
  assert.deepEqual(items[0].extra, { '1d_click': '150' })
})
