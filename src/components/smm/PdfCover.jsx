import { useEffect, useRef, useState } from 'react'

// Draws the first page of a LinkedIn document (PDF carousel) post. pdf.js is loaded only
// when such a post is on screen, so the rest of the page does not pay for it.
export function PdfCover({ src, onError }) {
  const canvasRef = useRef(null)
  const [ready, setReady] = useState(false)
  const onErrorRef = useRef(onError)

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    let cancelled = false
    let loadingTask = null

    ;(async () => {
      try {
        const [pdfjs, worker] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ])
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        loadingTask = pdfjs.getDocument({ url: src, withCredentials: true })
        const pdf = await loadingTask.promise
        const page = await pdf.getPage(1)
        const canvas = canvasRef.current
        if (cancelled || !canvas) return

        const base = page.getViewport({ scale: 1 })
        const scale = Math.min(3, 900 / base.width)
        const viewport = page.getViewport({ scale })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
        if (!cancelled) setReady(true)
      } catch {
        if (!cancelled) onErrorRef.current?.()
      }
    })()

    return () => {
      cancelled = true
      loadingTask?.destroy()
    }
  }, [src])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`h-full w-full object-cover transition-opacity ${ready ? 'opacity-100' : 'opacity-0'}`}
    />
  )
}
