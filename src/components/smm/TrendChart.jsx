import { useEffect, useRef, useState } from 'react'
import { Area, AreaChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import { formatCompact } from '../../lib/smmFormat'
import { formatNumber } from '../../lib/smmData'

const CHART_HEIGHT = 150

// headline — головна цифра над графіком; caption — пояснення/зміна поруч з нею;
// tone керує кольором caption (good / warn / muted).
export function TrendChart({ trend, headline, caption, tone = 'muted', note = '12 weeks' }) {
  const gradientId = `smm-${trend?.key || 'trend'}-gradient`
  const chartRef = useRef(null)
  const [chartWidth, setChartWidth] = useState(0)
  const target = Number(trend?.target) || null
  const values = (trend?.data || []).map((item) => item.value).filter((value) => value !== null)
  const hasData = values.length > 0
  const domainMax = target ? Math.max(target, ...values) : 'auto'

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
            Немає даних за ці тижні
          </div>
        ) : chartWidth > 0 ? (
          <AreaChart
            width={chartWidth}
            height={CHART_HEIGHT}
            data={trend.data}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="axisLabel"
              axisLine={{ stroke: 'var(--line)' }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={16}
              tick={{ fill: 'var(--muted)', fontSize: 11, fontWeight: 600 }}
            />
            <YAxis
              width={40}
              axisLine={false}
              tickLine={false}
              domain={target ? [0, Math.ceil(domainMax * 1.08)] : ['auto', 'auto']}
              tickCount={3}
              tickFormatter={(value) => formatCompact(value)}
              tick={{ fill: 'var(--muted)', fontSize: 11, fontWeight: 600 }}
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
                label={{
                  value: `${formatCompact(target)} goal`,
                  position: 'insideTopRight',
                  fill: 'var(--warn)',
                  fontSize: 11,
                  fontWeight: 600,
                }}
              />
            ) : null}
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--accent)"
              strokeWidth={2.5}
              fill={`url(#${gradientId})`}
              connectNulls
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0, fill: 'var(--accent-d)' }}
            />
          </AreaChart>
        ) : (
          <div className="h-full animate-pulse rounded-md bg-line2" />
        )}
      </div>
    </article>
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
    </div>
  )
}
