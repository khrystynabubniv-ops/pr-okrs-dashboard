import { useState } from 'react'
import {
  campaignMetrics,
  campaignMonthWord,
  formatInt,
  pluralUk,
} from '../../lib/promo'
import { CreativeGrid, MetricTiles } from './PromoCreatives'
import { Panel, PlatformBadge, TypeTag } from './PromoParts'

// Followers of a follower campaign: Meta's API does not report Instagram follows, so the number from
// Ads Manager ("Читачі в Instagram") is typed in. Saved on blur / Enter; empty removes the value.
function FollowsInput({ campaign, onSave }) {
  const initial = campaign.followsManual ?? ''
  const [value, setValue] = useState(String(initial))
  const [state, setState] = useState('')

  async function save() {
    const trimmed = value.trim()
    if (trimmed === String(initial)) return
    if (trimmed !== '' && !/^\d+$/.test(trimmed)) {
      setState('ціле число від 0')
      return
    }

    setState('збереження…')
    try {
      await onSave(campaign, trimmed === '' ? null : Number(trimmed))
      setState('збережено')
    } catch (error) {
      setState(`не збережено: ${error.message}`)
    }
  }

  return (
    <label className="pr-follows-input">
      <span>Followers з Ads Manager</span>
      <input
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        className="er-input"
        placeholder="внести"
        aria-label={`Followers: ${campaign.title}`}
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          setState('')
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <em>{state || '«Читачі в Instagram» за місяць · Meta не віддає їх через API'}</em>
    </label>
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
              <MetricTiles metrics={campaignMetrics(campaign, currency)} />
              {campaign.type === 'subs' && campaign.followsKey && onFollows ? (
                <FollowsInput
                  key={`${report.month}:${campaign.followsKey}:${campaign.followsManual ?? ''}`}
                  campaign={campaign}
                  onSave={onFollows}
                />
              ) : null}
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
            <CreativeGrid
              creatives={campaign.creatives}
              type={campaign.type}
              currency={currency}
              onOpen={onOpen}
            />
          </div>
        ))}
      </div>
    </Panel>
  )
}
