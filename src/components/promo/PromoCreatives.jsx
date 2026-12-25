import { useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react'
import { commentsLabel, creativeMetrics, formatInt, formatMoney, hasTrackedApplies } from '../../lib/promo'
import { CreativePreview } from './PromoParts'

// Followers tile that turns into an input on click: Meta's API does not report Instagram follows,
// so the number from Ads Manager ("Читачі в Instagram") is typed in. Saved on blur / Enter,
// Escape cancels, empty removes the value.
function FollowsTile({ metric, target, onSave }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [state, setState] = useState('')

  function start() {
    setValue(String(target.followsManual ?? ''))
    setState('')
    setEditing(true)
  }

  async function save() {
    const trimmed = value.trim()
    if (trimmed === String(target.followsManual ?? '')) {
      setEditing(false)
      return
    }
    if (trimmed !== '' && !/^\d+$/.test(trimmed)) {
      setState('ціле число')
      return
    }

    setState('…')
    try {
      await onSave(target, trimmed === '' ? null : Number(trimmed))
      setState('')
      setEditing(false)
    } catch (error) {
      setState('не збережено')
      window.alert(`Followers не збережено: ${error.message}`)
    }
  }

  if (editing) {
    return (
      <div className="pr-follows-tile editing">
        <span>{metric.label}{state ? ` · ${state}` : ''}</span>
        <input
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          autoFocus
          placeholder="з Ads Manager"
          aria-label={`Followers: ${target.title || target.name}`}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setEditing(false)
          }}
        />
      </div>
    )
  }

  return (
    <button
      type="button"
      className="pr-follows-tile"
      onClick={start}
      title="Клікніть, щоб внести «Читачі в Instagram» з Ads Manager — Meta не віддає їх через API"
    >
      <span>{metric.label}</span>
      <strong>{metric.value}</strong>
    </button>
  )
}

// Metric tiles; the Followers tile is editable when onFollows is given.
function MetricList({ metrics, target, onFollows }) {
  return metrics.map((metric) =>
    metric.edit === 'follows' && onFollows && target?.followsKey ? (
      <FollowsTile key={metric.label} metric={metric} target={target} onSave={onFollows} />
    ) : (
      <div key={metric.label}>
        <span>{metric.label}</span>
        <strong>{metric.value}</strong>
      </div>
    ),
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
          {type === 'vac' && hasTrackedApplies(creative) ? ` · ${formatInt(creative.clicks)} clicks` : ''}
        </p>
      </div>
      <div className="pr-creative-metrics">
        <MetricList metrics={metrics} target={creative} onFollows={onFollows} />
      </div>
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

export function MetricTiles({ metrics, target, onFollows }) {
  return (
    <div className="pr-campaign-metrics">
      <MetricList metrics={metrics} target={target} onFollows={onFollows} />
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
