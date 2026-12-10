// Storage for Instagram month snapshots and content-note screenshots
// (tables from migration 010). Without DATABASE_URL everything lives in memory.

import { randomUUID } from 'node:crypto'
import { isDatabaseConfigured, query } from '../db/index.js'

export function createSmmStore() {
  const memory = { snapshots: new Map(), images: new Map() }
  const useDb = () => isDatabaseConfigured()

  async function getSnapshot(month) {
    if (!useDb()) return memory.snapshots.get(month) || null
    const result = await query('select inputs, frozen_at from smm_month_snapshots where month = $1', [month])
    const row = result.rows[0]
    return row ? { inputs: row.inputs, frozenAt: new Date(row.frozen_at).toISOString() } : null
  }

  async function saveSnapshot(month, inputs) {
    const frozenAt = new Date().toISOString()
    if (!useDb()) {
      memory.snapshots.set(month, { inputs, frozenAt })
      return { inputs, frozenAt }
    }
    await query(
      `insert into smm_month_snapshots (month, inputs, frozen_at) values ($1, $2, now())
       on conflict (month) do update set inputs = excluded.inputs, frozen_at = now()`,
      [month, JSON.stringify(inputs)],
    )
    return { inputs, frozenAt }
  }

  async function listImages(month) {
    if (!useDb()) {
      return [...memory.images.values()]
        .filter((image) => image.month === month)
        .map((image) => ({ id: image.id, month: image.month, category: image.category, createdAt: image.createdAt }))
    }
    const result = await query(
      `select id, month, category, created_at from smm_content_note_images
       where month = $1 order by created_at`,
      [month],
    )
    return result.rows.map((row) => ({
      id: row.id,
      month: row.month,
      category: row.category,
      createdAt: new Date(row.created_at).toISOString(),
    }))
  }

  async function addImage({ month, category, contentType, data, userId }) {
    if (!useDb()) {
      const image = { id: randomUUID(), month, category, contentType, data, createdAt: new Date().toISOString() }
      memory.images.set(image.id, image)
      return { id: image.id, month, category, createdAt: image.createdAt }
    }
    const result = await query(
      `insert into smm_content_note_images (month, category, content_type, data, created_by)
       values ($1, $2, $3, $4, $5) returning id, created_at`,
      [month, category, contentType, data, userId || null],
    )
    const row = result.rows[0]
    return { id: row.id, month, category, createdAt: new Date(row.created_at).toISOString() }
  }

  async function getImage(id) {
    if (!useDb()) return memory.images.get(id) || null
    const result = await query('select content_type, data from smm_content_note_images where id = $1', [id])
    const row = result.rows[0]
    return row ? { contentType: row.content_type, data: row.data } : null
  }

  async function deleteImage(id) {
    if (!useDb()) return memory.images.delete(id)
    const result = await query('delete from smm_content_note_images where id = $1', [id])
    return result.rowCount > 0
  }

  return { getSnapshot, saveSnapshot, listImages, addImage, getImage, deleteImage }
}
