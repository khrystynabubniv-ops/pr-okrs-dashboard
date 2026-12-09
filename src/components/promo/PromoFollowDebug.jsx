import { useState } from 'react'
import { FlaskConical, RefreshCw } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { CollapsiblePanel } from './PromoParts'

// TEMPORARY: shows every field where Meta might report Instagram follows of the follower campaigns.
// Removed once the right field is wired into "New followers".
export function PromoFollowDebug({ monthKey }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [onlyFollows, setOnlyFollows] = useState(false)

  async function run() {
    setLoading(true)
    setError('')
    setOpen(true)

    try {
      setData(
        await apiRequest(`/api/promo/follow-debug?month=${encodeURIComponent(monthKey)}`, { forceRefresh: true }),
      )
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  const found = (data?.probes || []).flatMap((probe) =>
    probe.rows.flatMap((row) =>
      row.items.filter((item) => item.follow).map((item) => ({ probe: probe.label, row: row.name, ...item })),
    ),
  )

  const aside = (
    <div className="pr-panel-tools">
      {data?.ranAt ? <span className="pr-panel-note">перевірено {new Date(data.ranAt).toLocaleTimeString('uk-UA')}</span> : null}
      <button type="button" className="er-button er-button-ghost pr-small-button" onClick={run} disabled={loading}>
        <RefreshCw className={`er-button-icon${loading ? ' pr-spin' : ''}`} />
        {data ? 'Перевірити ще раз' : 'Запустити перевірку'}
      </button>
    </div>
  )

  return (
    <CollapsiblePanel
      title="Тест: де Meta віддає підписників"
      badge={
        <span className="er-code-badge">
          <FlaskConical className="er-badge-icon" />
          Тимчасово
        </span>
      }
      aside={aside}
      open={open}
      onToggle={() => setOpen((current) => !current)}
    >
      <p className="pr-quiet pr-debug-intro">
        Запитуємо Meta по кампаніях на підписників за обраний місяць різними способами (атрибуція, рівень, поля) і
        показуємо все, що вона повертає. Рядки, схожі на підписки, підсвічені. Порівняйте з «Читачі в Instagram» в Ads
        Manager за той самий період.
      </p>

      {error ? <p className="er-form-error">{error}</p> : null}
      {loading ? <p className="pr-quiet">Запитуємо Meta…</p> : null}
      {!data && !loading && !error ? <p className="pr-quiet">Натисніть «Запустити перевірку».</p> : null}

      {data && !data.probes.length ? <p className="pr-quiet">За цей місяць немає кампаній Meta.</p> : null}

      {data?.probes.length ? (
        <>
          <div className={`pr-debug-summary${found.length ? ' is-found' : ''}`}>
            {found.length ? (
              <>
                <strong>Знайдено {found.length} схожих на підписки значень:</strong>
                <ul>
                  {found.map((item, index) => (
                    <li key={index}>
                      <code>{item.source}</code> · <code>{item.type}</code> = <b>{item.value}</b> · {item.row} ·{' '}
                      <span className="pr-quiet">{item.probe}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <strong>
                У жодному з {data.probes.length} запитів Meta не повернула нічого схожого на підписки
                {data.onlySubs ? '' : ' (кампаній на підписників не знайдено — перевірено всі кампанії)'}.
              </strong>
            )}
          </div>

          <label className="pr-debug-filter">
            <input type="checkbox" checked={onlyFollows} onChange={(event) => setOnlyFollows(event.target.checked)} />
            Показувати лише схожі на підписки
          </label>

          {data.probes.map((probe) => (
            <section className="pr-debug-probe" key={probe.key}>
              <h4>{probe.label}</h4>
              {Object.keys(probe.params || {}).length ? (
                <p className="pr-debug-params">
                  {Object.entries(probe.params).map(([key, value]) => (
                    <code key={key}>
                      {key}={String(value)}
                    </code>
                  ))}
                </p>
              ) : null}
              {probe.error ? <p className="er-form-error">Meta: {probe.error}</p> : null}
              {!probe.error && !probe.rows.length ? <p className="pr-quiet">Порожня відповідь.</p> : null}
              {probe.rows.map((row, rowIndex) => {
                const items = onlyFollows ? row.items.filter((item) => item.follow) : row.items
                return (
                  <div className="pr-debug-row" key={rowIndex}>
                    <p className="pr-debug-row-name">
                      {row.name} {row.spend ? <span className="pr-quiet">· spend {row.spend}</span> : null}
                    </p>
                    {items.length ? (
                      <table className="pr-debug-table">
                        <thead>
                          <tr>
                            <th>Поле</th>
                            <th>Тип / indicator</th>
                            <th>Значення</th>
                            <th>Вікна атрибуції / інше</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((item, index) => (
                            <tr key={index} className={item.follow ? 'is-follow' : ''}>
                              <td><code>{item.source}</code></td>
                              <td><code>{item.type}</code></td>
                              <td>{item.value}</td>
                              <td>
                                {Object.entries(item.extra || {})
                                  .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`)
                                  .join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="pr-quiet">{onlyFollows ? 'Нічого схожого на підписки.' : 'Немає дій.'}</p>
                    )}
                  </div>
                )
              })}
            </section>
          ))}
        </>
      ) : null}
    </CollapsiblePanel>
  )
}
