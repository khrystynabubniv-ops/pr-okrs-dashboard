import { useState } from 'react'
import { MessageSquare } from 'lucide-react'
import {
  commentsLabel,
  dayWord,
  formatApplies,
  formatCostPerApply,
  formatInt,
  formatMoney,
  formatPercent,
  formatPeriod,
  formatUnitMoney,
  hasTrackedApplies,
  pluralUk,
  spanNote,
  vacancyCommentsPath,
} from '../../lib/promo'
import { Comments } from './PromoComments'
import { CreativeGrid, MetricTiles } from './PromoCreatives'
import { Panel, PlatformIcon, TypeTag } from './PromoParts'

const UNDEFINED_VACANCY_KEY = 'вакансію не визначено'

function TestMetrics({ test, currency }) {
  if (!hasTrackedApplies(test)) {
    return (
      <span className="pr-test-metrics">
        <span>
          Spend <b>{formatMoney(test.spend, currency)}</b>
        </span>
        <span>
          Clicks <b>{formatInt(test.clicks)}</b>
        </span>
        <span>
          CTR <b>{formatPercent(test.ctr)}</b>
        </span>
        <span>
          CPC <b>{formatUnitMoney(test.cpc, currency)}</b>
        </span>
      </span>
    )
  }

  return (
    <span className="pr-test-metrics">
      <span>
        Spend <b>{formatMoney(test.spend, currency)}</b>
      </span>
      <span>
        Applies <b>{formatApplies(test.applies)}</b>
      </span>
      <span>
        CPA <b>{formatCostPerApply(test.costPerApply, currency)}</b>
      </span>
      <span>
        CTR <b>{formatPercent(test.ctr)}</b>
      </span>
      <span>{formatInt(test.clicks)} clicks</span>
    </span>
  )
}

function PlatformBlock({ block, currency, onOpen }) {
  // A/B tests of the vacancy (cv / no cv, general / lookalike, country): own metrics, labels and creatives each.
  const tests = block.tests?.length > 1 ? block.tests : null
  const tracked = hasTrackedApplies(block)
  const metrics = tracked
    ? [
        { label: 'Spend', value: formatMoney(block.spend, currency) },
        { label: 'Applies', value: formatApplies(block.applies) },
        { label: 'CTR', value: formatPercent(block.ctr) },
        { label: 'CPA', value: formatCostPerApply(block.costPerApply, currency) },
      ]
    : [
        { label: 'Spend', value: formatMoney(block.spend, currency) },
        { label: 'Clicks', value: formatInt(block.clicks) },
        { label: 'CTR', value: formatPercent(block.ctr) },
        { label: 'CPC', value: formatUnitMoney(block.cpc, currency) },
      ]

  return (
    <div className="pr-platform">
      <div className="pr-platform-side">
        <div className="pr-platform-title">
          <PlatformIcon platform={block.platform} />
          {block.label}
        </div>
        <p className="pr-platform-period">
          {formatPeriod(block.start, block.end)} · {dayWord(block.days)}
        </p>
        <p className="pr-campaign-name">
          {block.campaigns.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </p>
        <MetricTiles metrics={metrics} />
        {tracked ? (
          <p className="pr-campaign-count">
            {formatInt(block.clicks)} clicks · CPC {formatUnitMoney(block.cpc, currency)}
          </p>
        ) : null}
      </div>
      {tests ? (
        <div className="pr-tests">
          {tests.map((test) => (
            <section className="pr-test" key={test.key}>
              <header className="pr-test-head">
                <span className="pr-test-kicker">Тест</span>
                <span className="pr-test-tag">{test.label}</span>
                <TestMetrics test={test} currency={currency} />
              </header>
              <CreativeGrid
                creatives={block.creatives.filter((creative) => test.adIds.includes(creative.adId))}
                type="vac"
                currency={currency}
                onOpen={onOpen}
              />
            </section>
          ))}
        </div>
      ) : (
        <CreativeGrid creatives={block.creatives} type="vac" currency={currency} onOpen={onOpen} />
      )}
    </div>
  )
}

function VacancyCard({ vacancy, report, onApplies, onFlushApplies, onOpen, onCommentsCount }) {
  const { currency } = report
  const tracked = vacancy.appliesSource === 'meta'
  const platformNames = vacancy.platforms.map((block) => block.label).join(' + ')
  const note = spanNote(vacancy.spanMonths, report.month)
  const [commentsOpen, setCommentsOpen] = useState(false)

  return (
    <article className="pr-vacancy">
      <header className="pr-vacancy-head">
        <div className="pr-vacancy-title">
          <TypeTag type="vac" />
          <h3>{vacancy.title}</h3>
          <p>
            {formatPeriod(vacancy.start, vacancy.end)} · {dayWord(vacancy.days)} · {platformNames}
          </p>
          {note ? <p className="pr-span-note">{note}</p> : null}
          <button
            type="button"
            className={`pr-comment-chip${vacancy.commentsCount ? ' has' : ''}`}
            aria-expanded={commentsOpen}
            onClick={() => setCommentsOpen((value) => !value)}
          >
            <MessageSquare />
            {commentsLabel(vacancy.commentsCount)}
          </button>
        </div>
        <div className="pr-vacancy-tiles">
          <div className="pr-vacancy-tile">
            <span>Spend</span>
            <strong>{formatMoney(vacancy.spend, currency)}</strong>
          </div>
          {tracked ? (
            <div className="pr-vacancy-tile pr-vacancy-input">
              <span>Applies</span>
              <strong>{formatApplies(vacancy.applies)}</strong>
              <em>{vacancy.metaApplies === null ? 'Meta —' : `авто з Meta: ${formatInt(vacancy.metaApplies)}`}</em>
              <label className="pr-ashby">
                <em>+ Ashby</em>
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="0"
                  title="Заявки з Ashby, яких немає в Meta. Додаються до цифри Meta."
                  aria-label={`Додаткові applies з Ashby: ${vacancy.title}`}
                  value={vacancy.ashbyApplies ?? ''}
                  onChange={(event) => onApplies(vacancy, event.target.value)}
                  onBlur={() => onFlushApplies(vacancy)}
                />
              </label>
            </div>
          ) : (
            <label className="pr-vacancy-tile pr-vacancy-input">
              <span>Applies</span>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                placeholder="внести"
                aria-label={`Applies: ${vacancy.title}`}
                value={vacancy.applies ?? ''}
                onChange={(event) => onApplies(vacancy, event.target.value)}
                onBlur={() => onFlushApplies(vacancy)}
              />
            </label>
          )}
          <div className="pr-vacancy-tile">
            <span>Cost per apply</span>
            <strong>{formatCostPerApply(vacancy.costPerApply, currency)}</strong>
            {tracked && vacancy.ashbyApplies && vacancy.metaSpend > 0 ? (
              <>
                <em>Meta + Ashby</em>
                <em>
                  без Ashby:{' '}
                  {formatCostPerApply(vacancy.metaApplies ? vacancy.metaSpend / vacancy.metaApplies : null, currency)}
                </em>
              </>
            ) : (
              <em>{tracked ? 'лише Meta' : vacancy.costPerApply === null ? 'внесіть applies' : 'усі платформи'}</em>
            )}
          </div>
          <div className="pr-vacancy-tile">
            <span>Days running</span>
            <strong>{formatInt(vacancy.days)}</strong>
          </div>
          <div className="pr-vacancy-tile">
            <span>Clicks</span>
            <strong>{formatInt(vacancy.clicks)}</strong>
          </div>
        </div>
      </header>
      {commentsOpen ? (
        <div className="pr-vacancy-comments">
          <Comments
            listPath={vacancyCommentsPath(report.month, vacancy.key)}
            itemPath={(id) => vacancyCommentsPath(report.month, vacancy.key, id)}
            focus
            note="коментарі до вакансії загалом · видно всій команді EB"
            onCountChange={(count) => onCommentsCount(vacancy.key, count)}
          />
        </div>
      ) : null}
      {vacancy.key === UNDEFINED_VACANCY_KEY ? (
        <p className="pr-vacancy-hint">
          У назвах цих оголошень немає вакансії. Назвіть оголошення за шаблоном{' '}
          <code>назва-вакансії_img_концепт_ua_v1</code> (адсет <code>junior-назва-вакансії-poland-december2026</code>) або кампанію за шаблоном{' '}
          <code>UNI | Вакансія | Назва | ММ.РРРР</code>.
        </p>
      ) : null}
      {vacancy.platforms.map((block) => (
        <PlatformBlock key={block.platform} block={block} currency={currency} onOpen={(creative, options) => onOpen(creative, options)} />
      ))}
    </article>
  )
}

export function PromoVacancies({ report, saveState, onApplies, onFlushApplies, onOpen, onCommentsCount }) {
  const count = report.vacancies.length

  return (
    <Panel
      title="Вакансії"
      aside={
        <span className="pr-panel-note">
          {count} {pluralUk(count, 'вакансія', 'вакансії', 'вакансій')}
          {saveState ? ` · ${saveState}` : ''}
        </span>
      }
    >
      <div className="pr-vacancies">
        {report.vacancies.map((vacancy) => (
          <VacancyCard
            key={vacancy.key}
            vacancy={vacancy}
            report={report}
            onApplies={onApplies}
            onFlushApplies={onFlushApplies}
            onOpen={onOpen}
            onCommentsCount={onCommentsCount}
          />
        ))}
      </div>
    </Panel>
  )
}
