import {
  campaignMetrics,
  campaignMonthWord,
  formatInt,
  formatMoney,
  formatPercent,
  formatUnitMoney,
  pluralUk,
  spanNote,
} from '../../lib/promo'
import { CreativeGrid, MetricTiles } from './PromoCreatives'
import { Panel, PlatformBadge, TypeTag } from './PromoParts'

// Ad sets of a campaign with their own totals; null when the campaign runs a single ad set.
function adsetsOf(campaign) {
  const groups = new Map()
  campaign.creatives.forEach((creative) => {
    const name = creative.adsetName || 'Без adset'
    if (!groups.has(name)) groups.set(name, { name, creatives: [], spend: 0, clicks: 0, impressions: 0, follows: 0 })
    const group = groups.get(name)
    group.creatives.push(creative)
    group.spend += creative.spend || 0
    group.clicks += creative.clicks || 0
    group.impressions += creative.impressions || 0
    group.follows += creative.follows || 0
  })
  if (groups.size < 2) return null
  return [...groups.values()].sort((a, b) => b.spend - a.spend)
}

function AdsetMetrics({ adset, type, currency }) {
  const ctr = adset.impressions ? (adset.clicks / adset.impressions) * 100 : 0
  const items =
    type === 'subs'
      ? [
          ['Spend', formatMoney(adset.spend, currency)],
          ['Followers', adset.follows ? `+${formatInt(adset.follows)}` : '—'],
          ['CPF', adset.follows ? formatUnitMoney(adset.spend / adset.follows, currency) : '—'],
          ['CTR', formatPercent(ctr)],
        ]
      : [
          ['Spend', formatMoney(adset.spend, currency)],
          ['Clicks', formatInt(adset.clicks)],
          ['CTR', formatPercent(ctr)],
          ['CPC', formatUnitMoney(adset.clicks ? adset.spend / adset.clicks : 0, currency)],
        ]

  return (
    <span className="pr-test-metrics">
      {items.map(([label, value]) => (
        <span key={label}>
          {label} <b>{value}</b>
        </span>
      ))}
    </span>
  )
}

function CampaignCreatives({ campaign, currency, onOpen, onFollows }) {
  const adsets = adsetsOf(campaign)
  const follows = campaign.type === 'subs' ? onFollows : undefined

  if (!adsets) {
    return <CreativeGrid creatives={campaign.creatives} type={campaign.type} currency={currency} onOpen={onOpen} onFollows={follows} />
  }

  return (
    <div className="pr-tests">
      {adsets.map((adset) => (
        <section className="pr-test" key={adset.name}>
          <header className="pr-test-head">
            <span className="pr-test-kicker">Adset</span>
            <span className="pr-test-tag">{adset.name}</span>
            <AdsetMetrics adset={adset} type={campaign.type} currency={currency} />
          </header>
          <CreativeGrid creatives={adset.creatives} type={campaign.type} currency={currency} onOpen={onOpen} onFollows={follows} />
        </section>
      ))}
    </div>
  )
}

// "Інші кампанії": everything that is not a vacancy (subscribers, awareness, unrecognized).
export function PromoCampaigns({ report, onOpen, onFollows }) {
  const { currency } = report

  return (
    <Panel
      title="Інші кампанії"
      aside={<span className="pr-panel-note">клік по прев’ю відкриває деталі</span>}
    >
      <div className="pr-campaigns">
        {report.otherCampaigns.map((campaign) => (
          <div className="pr-campaign" key={`${campaign.platform}:${campaign.id}`}>
            <div className="pr-campaign-head">
              <div className="pr-tag-row">
                <TypeTag type={campaign.type} />
                {campaign.platform === 'linkedin' ? <PlatformBadge platform="linkedin" /> : null}
              </div>
              <h3>
                {campaign.title}
                {campaign.type !== 'other' ? ` · ${campaignMonthWord(report.month)}` : ''}
              </h3>
              <p className="pr-campaign-name">{campaign.name}</p>
              {campaign.spanMonths?.length > 1 ? (
                <p className="pr-span-note">{spanNote(campaign.spanMonths, report.month)}</p>
              ) : null}
              <MetricTiles metrics={campaignMetrics(campaign, currency)} target={campaign} onFollows={onFollows} />
              {campaign.type === 'other' ? (
                <p className="pr-rename-hint">
                  Перейменуйте кампанію за шаблоном <code>UNI | Вакансія | Назва | ММ.РРРР</code>
                  {campaign.platform === 'linkedin' ? ' (у LinkedIn Campaign Manager)' : ''}, щоб вона потрапила у свій тип.
                </p>
              ) : null}
              <p className="pr-campaign-count">
                {formatInt(campaign.creatives.length)}{' '}
                {pluralUk(campaign.creatives.length, 'креатив', 'креативи', 'креативів')}
              </p>
            </div>
            <CampaignCreatives campaign={campaign} currency={currency} onOpen={onOpen} onFollows={onFollows} />
          </div>
        ))}
      </div>
    </Panel>
  )
}
