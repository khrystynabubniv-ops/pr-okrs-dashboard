import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { formatDateShort } from '../../lib/smmFormat'
import { ContentNoteImages } from './ContentNoteImages'

const DEFAULT_CATEGORIES = ['Колаби', 'Івенти', 'Рубрики / інше']

const CATEGORY_HINTS = {
  Колаби: {
    tag: 'sm-tag-violet',
    empty: 'Ще порожньо. Сюди: з ким колабились і що вийшло. Наприклад: «Колаб з @партнер — 2 рілз».',
    placeholder: 'Наприклад: Колаб з @партнер — 2 рілз',
  },
  Івенти: {
    tag: 'sm-tag-sky',
    empty: 'Ще порожньо. Сюди: івенти, які висвітлювали. Наприклад: «Thursday Talks — анонс + репортаж».',
    placeholder: 'Наприклад: Thursday Talks — анонс + репортаж',
  },
  'Рубрики / інше': {
    tag: 'sm-tag-rose',
    empty:
      'Ще порожньо. Сюди: рубрики, спецпроєкти, тренди, які пробували. Наприклад: «Рубрика [назва] — 3 пости».',
    placeholder: 'Наприклад: Рубрика [назва] — 3 пости',
  },
}

const CUSTOM_TAGS = ['sm-tag-indigo', 'sm-tag-good', 'sm-tag-warn', 'sm-tag-mute']

function categoryHint(category, index) {
  return (
    CATEGORY_HINTS[category] || {
      tag: CUSTOM_TAGS[index % CUSTOM_TAGS.length],
      empty: 'Ще порожньо. Додайте пункти — один пункт на рядок.',
      placeholder: 'Один пункт на рядок',
    }
  )
}

export function ContentNotes({ monthKey }) {
  const [state, setState] = useState({ monthKey, blocks: [], loading: true, error: '' })
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [addingName, setAddingName] = useState(null)
  const [images, setImages] = useState({ monthKey, list: [] })

  if (state.monthKey !== monthKey) {
    setState({ monthKey, blocks: [], loading: true, error: '' })
    setImages({ monthKey, list: [] })
    setEditing(null)
    setAddingName(null)
  }

  useEffect(() => {
    if (!monthKey) return undefined
    let isMounted = true

    apiRequest(`/api/smm/content-notes?month=${encodeURIComponent(monthKey)}`, {
      skipQueryCache: true,
    })
      .then((data) => {
        if (!isMounted) return
        setState({ monthKey, blocks: data?.blocks || [], loading: false, error: '' })
      })
      .catch((error) => {
        if (!isMounted) return
        setState({
          monthKey,
          blocks: DEFAULT_CATEGORIES.map((category) => ({ category, items: [] })),
          loading: false,
          error: error.message || 'Не вдалося завантажити нотатки.',
        })
      })

    apiRequest(`/api/smm/content-notes/images?month=${encodeURIComponent(monthKey)}`, {
      skipQueryCache: true,
    })
      .then((data) => {
        if (isMounted) setImages({ monthKey, list: data?.images || [] })
      })
      .catch(() => {})

    return () => {
      isMounted = false
    }
  }, [monthKey])

  function renderImages(category) {
    return (
      <ContentNoteImages
        monthKey={monthKey}
        category={category}
        images={images.list.filter((image) => image.category === category)}
        onAdded={(image) =>
          setImages((current) => ({ ...current, list: [...current.list, image] }))
        }
        onRemoved={(id) =>
          setImages((current) => ({ ...current, list: current.list.filter((image) => image.id !== id) }))
        }
      />
    )
  }

  async function persist(nextBlocks) {
    setSaving(true)
    setSaveError('')
    try {
      const saved = await apiRequest('/api/smm/content-notes', {
        method: 'PUT',
        body: JSON.stringify({
          month: monthKey,
          blocks: nextBlocks.map((block) => ({ category: block.category, items: block.items })),
        }),
      })
      setState((current) => ({ ...current, blocks: saved?.blocks || nextBlocks, error: '' }))
      return true
    } catch (error) {
      setSaveError(error.message || 'Не вдалося зберегти.')
      return false
    } finally {
      setSaving(false)
    }
  }

  function startEdit(block) {
    setEditing(block.category)
    setDraft((block.items || []).join('\n'))
    setSaveError('')
  }

  async function saveEdit() {
    const items = draft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const nextBlocks = state.blocks.map((block) =>
      block.category === editing ? { ...block, items } : block,
    )
    if (await persist(nextBlocks)) setEditing(null)
  }

  async function removeBlock(category) {
    const nextBlocks = state.blocks.filter((block) => block.category !== category)
    if (!(await persist(nextBlocks))) return
    setEditing(null)

    // Фото видаленого блоку теж прибираємо.
    const orphaned = images.list.filter((image) => image.category === category)
    await Promise.all(
      orphaned.map((image) =>
        apiRequest(`/api/smm/content-notes/images/${image.id}`, { method: 'DELETE' }).catch(() => {}),
      ),
    )
    setImages((current) => ({
      ...current,
      list: current.list.filter((image) => image.category !== category),
    }))
  }

  function addBlock(event) {
    event.preventDefault()
    const name = String(addingName || '').trim()
    if (!name) return
    if (state.blocks.some((block) => block.category.toLowerCase() === name.toLowerCase())) {
      setSaveError(`Блок «${name}» уже є.`)
      return
    }
    setState((current) => ({
      ...current,
      blocks: [...current.blocks, { category: name, items: [], isNew: true }],
    }))
    setAddingName(null)
    setEditing(name)
    setDraft('')
    setSaveError('')
  }

  function cancelEdit() {
    setState((current) => ({
      ...current,
      blocks: current.blocks.filter((block) => !(block.isNew && block.category === editing)),
    }))
    setEditing(null)
    setSaveError('')
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="m-0 font-semibold text-ink">Що було в контенті</p>
          <p className="mt-1 text-[13px] text-muted">
            Особливе цього місяця: колаби, івенти, рубрики. Кожен блок можна заповнити й
            відредагувати, один пункт на рядок.
          </p>
        </div>
        {addingName === null ? (
          <button
            type="button"
            className="sm-btn"
            onClick={() => setAddingName('')}
            disabled={state.loading}
          >
            <Plus className="h-4 w-4" />
            Додати блок
          </button>
        ) : (
          <form className="flex flex-wrap items-center gap-2" onSubmit={addBlock}>
            <label className="sr-only" htmlFor="sm-new-block">
              Назва блоку
            </label>
            <input
              id="sm-new-block"
              className="sm-input w-48"
              placeholder="Назва, напр. Спецпроєкти"
              value={addingName}
              maxLength={80}
              autoFocus
              onChange={(event) => setAddingName(event.target.value)}
            />
            <button type="submit" className="sm-btn sm-btn-primary" disabled={!addingName.trim()}>
              Додати
            </button>
            <button type="button" className="sm-btn" onClick={() => setAddingName(null)}>
              Скасувати
            </button>
          </form>
        )}
      </div>

      {state.error ? (
        <p className="mt-2 text-[13px] text-warn">Нотатки не завантажились: {state.error}</p>
      ) : null}
      {saveError ? <p className="mt-2 text-[13px] text-warn">{saveError}</p> : null}

      {state.loading ? (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {[1, 2, 3].map((item) => (
            <div key={item} className="h-24 animate-pulse rounded-lg bg-line2" />
          ))}
        </div>
      ) : (
        <div className="mt-3 grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))]">
          {state.blocks.map((block, index) => {
            const hint = categoryHint(block.category, index)
            const isDefault = DEFAULT_CATEGORIES.includes(block.category)
            const inputId = `sm-note-${index}`

            if (editing === block.category) {
              return (
                <div key={block.category} className="sm-note-block is-editing">
                  <label htmlFor={inputId} className="sm-label block">
                    <span className={`sm-tag sm-tag-pill ${hint.tag}`}>{block.category}</span> ·
                    редагування
                  </label>
                  <textarea
                    id={inputId}
                    rows={4}
                    className="sm-textarea mt-2"
                    placeholder={hint.placeholder}
                    value={draft}
                    autoFocus
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <p className="mt-1.5 text-xs text-muted">Один пункт на рядок</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="sm-btn sm-btn-primary"
                      onClick={saveEdit}
                      disabled={saving}
                    >
                      Зберегти
                    </button>
                    <button type="button" className="sm-btn" onClick={cancelEdit} disabled={saving}>
                      Скасувати
                    </button>
                    {!isDefault && !block.isNew ? (
                      <button
                        type="button"
                        className="sm-btn sm-btn-sm ml-auto"
                        onClick={() => removeBlock(block.category)}
                        disabled={saving}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Видалити блок
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            }

            if (!block.items?.length) {
              return (
                <div key={block.category} className="sm-note-block is-empty">
                  <p className="sm-label">
                    <span className={`sm-tag sm-tag-pill ${hint.tag}`}>{block.category}</span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{hint.empty}</p>
                  <button
                    type="button"
                    className="sm-btn sm-btn-outline-accent mt-2.5"
                    onClick={() => startEdit(block)}
                    aria-label={`Заповнити: ${block.category}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Заповнити
                  </button>
                  {renderImages(block.category)}
                </div>
              )
            }

            return (
              <div key={block.category} className="sm-note-block">
                <div className="flex items-center justify-between gap-2">
                  <p className="sm-label">
                    <span className={`sm-tag sm-tag-pill ${hint.tag}`}>{block.category}</span>
                  </p>
                  <button
                    type="button"
                    className="sm-btn sm-btn-sm"
                    onClick={() => startEdit(block)}
                    aria-label={`Редагувати: ${block.category}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Редагувати
                  </button>
                </div>
                <ul className="mb-0 mt-2 list-disc pl-[18px] text-sm leading-relaxed text-ink">
                  {block.items.map((item, itemIndex) => (
                    <li key={itemIndex}>{item}</li>
                  ))}
                </ul>
                {block.updatedAt ? (
                  <p className="mt-2 text-xs text-muted">
                    Оновлено {formatDateShort(block.updatedAt)}
                    {block.updatedByName ? ` · ${block.updatedByName}` : ''}
                  </p>
                ) : null}
                {renderImages(block.category)}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
