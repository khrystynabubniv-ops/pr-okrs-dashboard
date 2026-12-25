// Postgres access for Promo Results (tables are created by migration 004_promo.sql).

import { isDatabaseConfigured, query } from '../db/index.js'

function requireDatabase(createHttpError) {
  if (!isDatabaseConfigured()) {
    throw createHttpError(
      503,
      'Для сторінки «Промо» потрібен DATABASE_URL: у БД зберігаються snapshot Meta, AI-аналіз і коментарі.',
    )
  }
}

export function createPromoStore({ createHttpError }) {
  const ready = () => requireDatabase(createHttpError)

  return {
    async getSnapshot(monthKey) {
      ready()
      const result = await query(
        `select to_char(month, 'YYYY-MM') as month, fetched_at, payload
         from promo_snapshots where month = $1::date`,
        [`${monthKey}-01`],
      )
      const row = result.rows[0]
      if (!row) return null

      return {
        ...row.payload,
        month: row.month,
        fetchedAt: new Date(row.fetched_at).toISOString(),
      }
    },

    async saveSnapshot(monthKey, payload) {
      ready()
      const result = await query(
        `insert into promo_snapshots (month, fetched_at, payload)
         values ($1::date, now(), $2)
         on conflict (month)
         do update set fetched_at = now(), payload = excluded.payload
         returning fetched_at`,
        [`${monthKey}-01`, JSON.stringify(payload)],
      )

      return { ...payload, month: monthKey, fetchedAt: new Date(result.rows[0].fetched_at).toISOString() }
    },

    async getLatestAnalysis(monthKey, type) {
      ready()
      const result = await query(
        `select to_char(month, 'YYYY-MM') as month, type, created_at, model, input_hash, result, status
         from promo_analyses
         where month = $1::date and type = $2
         order by created_at desc
         limit 1`,
        [`${monthKey}-01`, type],
      )
      const row = result.rows[0]
      if (!row) return null

      return {
        month: row.month,
        type: row.type,
        createdAt: new Date(row.created_at).toISOString(),
        model: row.model,
        inputHash: row.input_hash,
        result: row.result,
        status: row.status,
      }
    },

    async insertAnalysis({ monthKey, type, userId, model, inputHash, result, status }) {
      ready()
      const inserted = await query(
        `insert into promo_analyses (month, type, created_by, model, input_hash, result, status)
         values ($1::date, $2, $3, $4, $5, $6, $7)
         returning created_at`,
        [`${monthKey}-01`, type, userId || null, model || '', inputHash, JSON.stringify(result), status],
      )

      return {
        month: monthKey,
        type,
        createdAt: new Date(inserted.rows[0].created_at).toISOString(),
        model: model || '',
        inputHash,
        result,
        status,
      }
    },

    // { block: { content, updatedAt, updatedByName } } for one month and campaign type.
    async listBlockEdits(monthKey, type) {
      ready()
      const result = await query(
        `select block, content, updated_by_name, updated_at
         from promo_block_edits where month = $1::date and type = $2`,
        [`${monthKey}-01`, type],
      )
      return Object.fromEntries(result.rows.map((row) => [row.block, mapEditRow(row)]))
    },

    async saveBlockEdit({ monthKey, type, block, content, userId, userName }) {
      ready()
      const result = await query(
        `insert into promo_block_edits (month, type, block, content, updated_by, updated_by_name)
         values ($1::date, $2, $3, $4, $5, $6)
         on conflict (month, type, block)
         do update set content = excluded.content,
                       updated_by = excluded.updated_by,
                       updated_by_name = excluded.updated_by_name,
                       updated_at = now()
         returning block, content, updated_by_name, updated_at`,
        [`${monthKey}-01`, type, block, JSON.stringify(content), userId || null, userName || ''],
      )
      return mapEditRow(result.rows[0])
    },

    async deleteBlockEdit({ monthKey, type, block }) {
      ready()
      await query(`delete from promo_block_edits where month = $1::date and type = $2 and block = $3`, [
        `${monthKey}-01`,
        type,
        block,
      ])
    },

    async listComments(platform, adId) {
      ready()
      const result = await query(
        `select id, platform, ad_id, author_id, author_name, text, created_at, edited_at
         from promo_creative_comments
         where platform = $1 and ad_id = $2 and deleted_at is null
         order by created_at asc`,
        [platform, adId],
      )
      return result.rows.map(mapCommentRow)
    },

    // All live comments of many targets at once (used as context for the AI analysis).
    // pairs: [{ platform, adId }] -> [comment], oldest first.
    async listCommentsFor(pairs) {
      ready()
      if (!pairs.length) return []

      const wanted = new Set(pairs.map((pair) => `${pair.platform}:${pair.adId}`))
      const result = await query(
        `select id, platform, ad_id, author_id, author_name, text, created_at, edited_at
         from promo_creative_comments
         where platform = any($1::text[]) and ad_id = any($2::text[]) and deleted_at is null
         order by created_at asc`,
        [[...new Set(pairs.map((pair) => pair.platform))], [...new Set(pairs.map((pair) => pair.adId))]],
      )
      return result.rows
        .filter((row) => wanted.has(`${row.platform}:${row.ad_id}`))
        .map((row) => ({ ...mapCommentRow(row), adId: row.ad_id }))
    },

    async addComment({ platform, adId, authorId, authorName, text }) {
      ready()
      const result = await query(
        `insert into promo_creative_comments (platform, ad_id, author_id, author_name, text)
         values ($1, $2, $3, $4, $5)
         returning id, platform, ad_id, author_id, author_name, text, created_at, edited_at`,
        [platform, adId, authorId || null, authorName, text],
      )
      return mapCommentRow(result.rows[0])
    },

    // Returns { status: 'updated', comment } | { status: 'forbidden' } | { status: 'missing' }.
    async updateComment({ platform, adId, id, userId, text }) {
      ready()
      const found = await query(
        `select author_id from promo_creative_comments
         where id::text = $1 and platform = $2 and ad_id = $3 and deleted_at is null`,
        [id, platform, adId],
      )
      const row = found.rows[0]
      if (!row) return { status: 'missing' }

      const own = userId ? row.author_id === userId : row.author_id === null
      if (!own) return { status: 'forbidden' }

      const result = await query(
        `update promo_creative_comments set text = $2, edited_at = now()
         where id::text = $1
         returning id, platform, ad_id, author_id, author_name, text, created_at, edited_at`,
        [id, text],
      )
      return { status: 'updated', comment: mapCommentRow(result.rows[0]) }
    },

    // Returns 'deleted', 'forbidden' or 'missing'.
    async deleteComment({ platform, adId, id, userId }) {
      ready()
      const found = await query(
        `select author_id from promo_creative_comments
         where id::text = $1 and platform = $2 and ad_id = $3 and deleted_at is null`,
        [id, platform, adId],
      )
      const row = found.rows[0]
      if (!row) return 'missing'

      const own = userId ? row.author_id === userId : row.author_id === null
      if (!own) return 'forbidden'

      await query(`update promo_creative_comments set deleted_at = now() where id::text = $1`, [id])
      return 'deleted'
    },

    // pairs: [{ platform, adId }] -> { 'platform:adId': count }
    async commentCounts(pairs) {
      ready()
      if (!pairs.length) return {}

      const result = await query(
        `select platform, ad_id, count(*)::int as total
         from promo_creative_comments
         where platform = any($1::text[]) and ad_id = any($2::text[]) and deleted_at is null
         group by platform, ad_id`,
        [[...new Set(pairs.map((pair) => pair.platform))], [...new Set(pairs.map((pair) => pair.adId))]],
      )
      return Object.fromEntries(result.rows.map((row) => [`${row.platform}:${row.ad_id}`, row.total]))
    },

    // { campaignKey: follows } for one month (follower campaigns, entered by hand).
    async listFollows(monthKey) {
      ready()
      const result = await query(
        `select campaign_key, follows from promo_campaign_follows where month = $1::date`,
        [`${monthKey}-01`],
      )
      return Object.fromEntries(result.rows.map((row) => [row.campaign_key, row.follows]))
    },

    // follows === null removes the value.
    async setFollows({ monthKey, campaignKey, title, follows, userId }) {
      ready()

      if (follows === null) {
        await query(`delete from promo_campaign_follows where month = $1::date and campaign_key = $2`, [
          `${monthKey}-01`,
          campaignKey,
        ])
        return null
      }

      const result = await query(
        `insert into promo_campaign_follows (month, campaign_key, campaign_title, follows, updated_by)
         values ($1::date, $2, $3, $4, $5)
         on conflict (month, campaign_key)
         do update set follows = excluded.follows,
                       campaign_title = excluded.campaign_title,
                       updated_by = excluded.updated_by,
                       updated_at = now()
         returning follows`,
        [`${monthKey}-01`, campaignKey, title || '', follows, userId || null],
      )
      return result.rows[0].follows
    },

    // { vacancyKey: applies } for one month.
    async listApplies(monthKey) {
      ready()
      const result = await query(
        `select vacancy_key, applies from promo_vacancy_applies where month = $1::date`,
        [`${monthKey}-01`],
      )
      return Object.fromEntries(result.rows.map((row) => [row.vacancy_key, row.applies]))
    },

    // applies === null removes the value.
    async setApplies({ monthKey, vacancyKey, title, applies, userId }) {
      ready()

      if (applies === null) {
        await query(`delete from promo_vacancy_applies where month = $1::date and vacancy_key = $2`, [
          `${monthKey}-01`,
          vacancyKey,
        ])
        return null
      }

      const result = await query(
        `insert into promo_vacancy_applies (month, vacancy_key, vacancy_title, applies, updated_by)
         values ($1::date, $2, $3, $4, $5)
         on conflict (month, vacancy_key)
         do update set applies = excluded.applies,
                       vacancy_title = excluded.vacancy_title,
                       updated_by = excluded.updated_by,
                       updated_at = now()
         returning applies`,
        [`${monthKey}-01`, vacancyKey, title || '', applies, userId || null],
      )
      return result.rows[0].applies
    },

    // { vacancyKey: applies } from Ashby that Meta did not report, for one month.
    async listAshbyApplies(monthKey) {
      ready()
      const result = await query(
        `select vacancy_key, applies from promo_vacancy_ashby_applies where month = $1::date`,
        [`${monthKey}-01`],
      )
      return Object.fromEntries(result.rows.map((row) => [row.vacancy_key, row.applies]))
    },

    // applies === null removes the value.
    async setAshbyApplies({ monthKey, vacancyKey, title, applies, userId }) {
      ready()

      if (applies === null) {
        await query(`delete from promo_vacancy_ashby_applies where month = $1::date and vacancy_key = $2`, [
          `${monthKey}-01`,
          vacancyKey,
        ])
        return null
      }

      const result = await query(
        `insert into promo_vacancy_ashby_applies (month, vacancy_key, vacancy_title, applies, updated_by)
         values ($1::date, $2, $3, $4, $5)
         on conflict (month, vacancy_key)
         do update set applies = excluded.applies,
                       vacancy_title = excluded.vacancy_title,
                       updated_by = excluded.updated_by,
                       updated_at = now()
         returning applies`,
        [`${monthKey}-01`, vacancyKey, title || '', applies, userId || null],
      )
      return result.rows[0].applies
    },

    // [{ month, fetchedAt }] of every saved month, oldest first.
    async listSnapshotMonths() {
      ready()
      const result = await query(
        `select to_char(month, 'YYYY-MM') as month, fetched_at from promo_snapshots order by month`,
      )
      return result.rows.map((row) => ({ month: row.month, fetchedAt: new Date(row.fetched_at).toISOString() }))
    },

    // Map 'platform:key' -> { fullSize } of the images we keep.
    async listImages() {
      ready()
      const result = await query('select platform, image_key, full_size from promo_creative_images')
      return new Map(result.rows.map((row) => [`${row.platform}:${row.image_key}`, { fullSize: row.full_size }]))
    },

    async getImage(platform, key) {
      ready()
      const result = await query(
        'select content_type, data from promo_creative_images where platform = $1 and image_key = $2',
        [platform, key],
      )
      const row = result.rows[0]
      return row ? { contentType: row.content_type, data: row.data } : null
    },

    async saveImage({ platform, key, contentType, data, fullSize }) {
      ready()
      await query(
        `insert into promo_creative_images (platform, image_key, content_type, data, full_size)
         values ($1, $2, $3, $4, $5)
         on conflict (platform, image_key)
         do update set content_type = excluded.content_type,
                       data = excluded.data,
                       full_size = excluded.full_size`,
        [platform, key, contentType, data, fullSize],
      )
    },
  }
}

function mapEditRow(row) {
  return {
    content: row.content,
    updatedAt: new Date(row.updated_at).toISOString(),
    updatedByName: row.updated_by_name || '',
  }
}

function mapCommentRow(row) {
  return {
    id: row.id,
    platform: row.platform,
    authorId: row.author_id || null,
    authorName: row.author_name || '',
    text: row.text,
    createdAt: new Date(row.created_at).toISOString(),
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
  }
}
