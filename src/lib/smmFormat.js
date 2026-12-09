export const POST_TYPE_LABELS = {
  reel: 'Reel',
  carousel: 'Carousel',
  static: 'Static',
  story: 'Story',
}

export const POST_TAG_CLASSES = {
  Найкращий: 'sm-tag-indigo',
  Найгірший: 'sm-tag-rose',
}

export const BENCHMARK_TAG_CLASSES = {
  green: 'sm-tag-good',
  yellow: 'sm-tag-warn',
  red: 'sm-tag-rose',
}

const MONTH_LOCATIVE = [
  'січні',
  'лютому',
  'березні',
  'квітні',
  'травні',
  'червні',
  'липні',
  'серпні',
  'вересні',
  'жовтні',
  'листопаді',
  'грудні',
]

const MONTH_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру']

export function formatPostDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'

  return date.toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: 'short',
  })
}

// "2026-12" → "грудні"
export function monthLocative(monthKey) {
  const month = Number(String(monthKey || '').split('-')[1])
  return MONTH_LOCATIVE[month - 1] || ''
}

// "2026-12" → "1–31 гру 2026"
export function monthPeriodLabel(monthKey) {
  const [year, month] = String(monthKey || '').split('-').map(Number)
  if (!year || !month) return ''
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `1–${lastDay} ${MONTH_SHORT[month - 1]} ${year}`
}

// 1 пост, 2 пости, 5 постів
export function pluralUk(count, one, few, many) {
  const n = Math.abs(Number(count)) % 100
  const last = n % 10
  if (n > 10 && n < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

export function formatCompact(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
  const number = Number(value)
  if (Math.abs(number) >= 1000) {
    return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(number / 1000)}K`
  }
  return new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(number)
}

export function formatDateShort(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('uk-UA', { day: '2-digit', month: 'short' })
}

export function formatDateTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.toLocaleDateString('uk-UA', { day: '2-digit', month: 'short', year: 'numeric' })
  const time = date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
  return `${day.replace(/\s*р\.?$/, '')}, ${time}`
}
