import { useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react'
import { commentsLabel, creativeMetrics, formatMoney } from '../../lib/promo'
import { CreativePreview } from './PromoParts'

// Followers typed in from Ads Manager ("Читачі в Instagram") for a follower campaign or one of its ads:
// Meta's API does not report Instagram follows. Saved on blur / Enter; empty removes the value.
export function FollowsInput({ target, onSave, label, hint, placeholder = 'внести', compact = false }) {
  const initial = target.followsManual ?? ''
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
      await onSave(target, trimmed === '' ? null : Number(trimmed))
      setState('збережено')
    } catch (error) {
      setState(`не збережено: ${error.message}`)
    }
  }

  return (
    <label className={`pr-follows-input${compact ? ' compact' : ''}`}>
      <span>{label}</span>
      <input
        type="number"
        min="0"
        step="1"
        inputMode="numeric"
        className="er-input"
        placeholder={placeholder}
        aria-label={`Followers: ${target.title || target.name}`}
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
      {state || hint ? <em>{state || hint}</em> : null}
    </label>
  )
}

// One ad: preview with label, name, budget share, clicks/CTR/CPC and a comments link.
// `type` is the campaign type (subs shows followers instead of clicks).
export function CreativeCard({ creative, type, currency, onOpen, onFollows }) {
  const metrics = creativeMetrics(creative, type, currency)

  return (
    <article className="pr-creative">
      <CreativePreview
        creative={creative}
        onClick={() => onOpen(creative)}
        ariaLabel={`Прев’ю: ${creative.name}`}
      />
      <div className="pr-creative-info">
        <h4 className="pr-creative-name" title={creative.name}>
          {creative.name}
        </h4>
        <p className="pr-creative-share">
          {formatMoney(creative.spend, currency)} · {Math.round(creative.sharePct)}% of budget
        </p>
      </div>
      <div className="pr-creative-metrics">
        {metrics.map((metric) => (
          <div key={metric.label}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
          </div>
        ))}
      </div>
      {onFollows && creative.followsKey ? (
        <FollowsInput
          key={`${creative.followsKey}:${creative.followsManual ?? ''}`}
          target={creative}
          onSave={onFollows}
          label="Followers креативу"
          compact
        />
      ) : null}
      <button
        type="button"
        className={`pr-comment-chip${creative.commentsCount ? ' has' : ''}`}
        onClick={() => onOpen(creative, { focusComments: true })}
      >
        <MessageSquare />
        {commentsLabel(creative.commentsCount)}
      </button>
    </article>
  )
}

export function MetricTiles({ metrics }) {
  return (
    <div className="pr-campaign-metrics">
      {metrics.map((metric) => (
        <div key={metric.label}>
          <span>{metric.label}</span>
          <strong>{metric.value}</strong>
        </div>
      ))}
    </div>
  )
}

// Creatives per row: 3 on desktop, 2 below 1100px (same breakpoint as the CSS grid).
const NARROW_QUERY = '(max-width: 1100px)'

function subscribeNarrow(callback) {
  const media = window.matchMedia(NARROW_QUERY)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

function useColumns() {
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  )
  return narrow ? 2 : 3
}

// Shows only the first row of ads; "Показати все" reveals the rest.
export function CreativeGrid({ creatives, type, currency, onOpen, onFollows }) {
  const columns = useColumns()
  const [expanded, setExpanded] = useState(false)
  const collapsible = creatives.length > columns
  const visible = collapsible && !expanded ? creatives.slice(0, columns) : creatives

  return (
    <div className="pr-creatives-col">
      <div className="pr-creatives">
        {visible.map((creative) => (
          <CreativeCard
            key={`${creative.platform}:${creative.adId}`}
            creative={creative}
            type={type}
            currency={currency}
            onOpen={onOpen}
            onFollows={onFollows}
          />
        ))}
      </div>
      {collapsible ? (
        <button type="button" className="pr-show-all" onClick={() => setExpanded((value) => !value)}>
          {expanded ? <ChevronUp /> : <ChevronDown />}
          {expanded ? 'Згорнути' : `Показати все (${creatives.length})`}
        </button>
      ) : null}
    </div>
  )
}
