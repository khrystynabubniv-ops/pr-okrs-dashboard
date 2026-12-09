import { useEffect, useRef, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import { formatCompact } from '../../lib/smmFormat'
import { formatNumber } from '../../lib/smmData'

const CHART_HEIGHT = 150

// headline — головна цифра над графіком; caption — пояснення/зміна поруч з нею;
// tone керує кольором caption (good / warn / muted).
export function TrendChart({ trend, headline, caption, tone = 'muted', note = '6 months' }) {
  const chartRef = useRef(null)
  const [chartWidth, setChartWidth] = useState(0)
  const target = Number(trend?.target) || null
  const values = (trend?.data || []).map((item) => item.value).filter((value) => value !== null)
  const hasData = values.length > 0
  const [domainMin, domainMax] = axisBounds(values, target)

  useEffect(() => {
    const node = chartRef.current
    if (!node) return undefined

    function updateWidth() {
      setChartWidth(Math.max(0, Math.floor(node.getBoundingClientRect().width)))
    }

    updateWidth()

    if (!window.ResizeObserver) return undefined

    const observer = new window.ResizeObserver((entries) => {
      setChartWidth(Math.max(0, Math.floor(entries[0].contentRect.width)))
    })
    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  const captionClass =
    tone === 'good' ? 'text-good' : tone === 'warn' ? 'text-warn' : 'text-muted'

  return (
    <article className="sm-card min-w-0 p-[18px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="m-0 font-semibold text-ink">{trend.title}</p>
        <p className="sm-label text-right">{note}</p>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="sm-num text-[22px]">{headline}</p>
        {caption ? <span className={`text-[13px] font-semibold ${captionClass}`}>{caption}</span> : null}
      </div>
      <div ref={chartRef} className="mt-3 h-[150px] min-w-0">
        {!hasData ? (
          <div className="grid h-full place-items-center rounded-md bg-bg text-sm text-muted">
            Немає даних за ці місяці
          </div>
        ) : chartWidth > 0 ? (
          <LineChart
            width={chartWidth}
            height={CHART_HEIGHT}
            data={trend.data}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--hover-soft-d)" />
            <XAxis
              dataKey="axisLabel"
              axisLine={{ stroke: 'var(--line)' }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={8}
              tick={{ fill: 'var(--muted)', fontSize: 11, fontWeight: 600 }}
            />
            <YAxis
              width={40}
              axisLine={false}
              tickLine={false}
              domain={[domainMin, domainMax]}
              ticks={target && target < domainMax ? [domainMin, target, domainMax] : [domainMin, domainMax]}
              interval={0}
              tick={<AxisTick target={target} />}
            />
            <Tooltip
              cursor={{ stroke: 'var(--line)' }}
              content={<TrendTooltip metricLabel={trend.metricLabel} />}
            />
            {target ? (
              <ReferenceLine
                y={target}
                stroke="var(--warn)"
                strokeDasharray="5 5"
                ifOverflow="extendDomain"
              />
            ) : null}
            <Line
              type="linear"
              dataKey="value"
              stroke="var(--accent)"
              strokeWidth={2.5}
              connectNulls
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0, fill: 'var(--accent-d)' }}
              isAnimationActive={false}
            />
          </LineChart>
        ) : (
          <div className="h-full animate-pulse rounded-md bg-line2" />
        )}
      </div>
    </article>
  )
}

function AxisTick({ x, y, payload, target }) {
  const isTarget = target && payload?.value === target
  return (
    <text
      x={x}
      y={y}
      dy={4}
      textAnchor="end"
      fill={isTarget ? 'var(--warn)' : 'var(--muted)'}
      fontSize={11}
      fontWeight={600}
    >
      {formatCompact(payload?.value)}
    </text>
  )
}

function TrendTooltip({ active, payload, metricLabel }) {
  if (!active || !payload?.length) return null
  const point = payload[0]?.payload || {}

  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-ink">{point.week}</p>
      <p className="mt-1 text-ink2">
        {metricLabel}:{' '}
        {point.value === null || point.value === undefined ? '—' : formatNumber(point.value)}
      </p>
      {Number.isFinite(point.net) ? (
        <p className="mt-0.5 text-ink2">
          Net: {point.net > 0 ? '+' : ''}
          {formatNumber(point.net)}
        </p>
      ) : null}
    </div>
  )
}

// Дві мітки на осі Y, як на макеті: нижня й верхня межа. Для графіка з ціллю верх = max(ціль, дані),
// низ ≤ половини цілі, щоб лінія цілі завжди була видна.
function axisBounds(values, target) {
  if (!values.length) return [0, target || 1]
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (target) {
    max = Math.max(max, target)
    min = Math.min(min, target / 2)
  }
  if (min === max) {
    min -= Math.abs(min) * 0.1 || 1
    max += Math.abs(max) * 0.1 || 1
  }
  const step = niceStep(max - min)
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step]
}

function niceStep(range) {
  const raw = range / 10
  const power = 10 ** Math.floor(Math.log10(raw || 1))
  return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw) || power
}
