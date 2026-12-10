import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { apiRequest } from '../../lib/api'

const MAX_SIDE = 2000
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

// Screenshot -> at most 2000px on the long side, WebP. GIFs are sent as they are.
async function prepareImage(file) {
  if (file.type === 'image/gif') {
    return { contentType: file.type, data: await readAsDataUrl(file) }
  }

  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()

  const data = canvas.toDataURL('image/webp', 0.9)
  if (data.startsWith('data:image/webp')) return { contentType: 'image/webp', data }
  return { contentType: 'image/png', data: canvas.toDataURL('image/png') }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function ContentNoteImages({ monthKey, category, images, onAdded, onRemoved }) {
  const inputRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    if (!preview) return undefined
    const close = (event) => event.key === 'Escape' && setPreview(null)
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [preview])

  async function upload(files) {
    const list = [...(files || [])].filter((file) => file.type.startsWith('image/'))
    if (!list.length) return

    setUploading(true)
    setError('')
    try {
      for (const file of list) {
        const prepared = await prepareImage(file)
        const image = await apiRequest('/api/smm/content-notes/images', {
          method: 'POST',
          body: JSON.stringify({ month: monthKey, category, ...prepared }),
        })
        onAdded(image)
      }
    } catch (requestError) {
      setError(requestError.message || 'Не вдалося завантажити фото.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function remove(image) {
    if (!window.confirm('Видалити це фото?')) return
    setError('')
    try {
      await apiRequest(`/api/smm/content-notes/images/${image.id}`, { method: 'DELETE' })
      onRemoved(image.id)
    } catch (requestError) {
      setError(requestError.message || 'Не вдалося видалити фото.')
    }
  }

  return (
    <div className="mt-3">
      {images.length ? (
        <div className="mb-2.5 grid grid-cols-3 gap-2">
          {images.map((image) => (
            <div key={image.id} className="group relative">
              <button
                type="button"
                className="block aspect-square w-full overflow-hidden rounded-lg border border-line bg-line2 p-0"
                onClick={() => setPreview(image)}
                aria-label="Відкрити фото"
              >
                <img src={image.url} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
              <button
                type="button"
                className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface/90 text-ink2 opacity-0 transition group-hover:opacity-100 focus:opacity-100"
                onClick={() => remove(image)}
                aria-label="Видалити фото"
                title="Видалити фото"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        id={`sm-note-file-${category}`}
        onChange={(event) => upload(event.target.files)}
      />
      <button
        type="button"
        className="sm-btn sm-btn-sm"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
      >
        <ImagePlus className="h-3.5 w-3.5" />
        {uploading ? 'Завантажую…' : 'Додати фото'}
      </button>
      {error ? <p className="mt-1.5 text-[13px] text-warn">{error}</p> : null}

      {preview ? (
        <div
          className="sm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Фото зі статистикою"
          onClick={() => setPreview(null)}
        >
          <img
            src={preview.url}
            alt=""
            className="max-h-[90vh] max-w-[92vw] rounded-lg bg-surface object-contain shadow-xl"
          />
        </div>
      ) : null}
    </div>
  )
}
