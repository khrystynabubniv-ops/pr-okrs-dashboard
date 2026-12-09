// Storage for the SMM LinkedIn block (tables from migration 009_linkedin_page.sql).
// Without DATABASE_URL (local dev) everything lives in memory for the process lifetime.

import { isDatabaseConfigured, query, transaction } from '../db/index.js'

export function createLinkedInPageStore() {
  const memory = { months: new Map(), posts: new Map(), images: new Map(), comments: new Map() }
  const useDb = () => isDatabaseConfigured()

  async function getMonth(monthKey) {
    if (!useDb()) {
      const month = memory.months.get(monthKey)
      return month ? { ...month, posts: memory.posts.get(monthKey) || [] } : null
    }

    const result = await query('select * from linkedin_page_months where month = $1', [monthKey])
    const row = result.rows[0]
    if (!row) return null

    const posts = await query(
      'select * from linkedin_page_posts where month = $1 order by published_at desc',
      [monthKey],
    )

    return {
      month: row.month,
      totalFollowers: row.total_followers,
      newFollowers: row.new_followers,
      pageViews: row.page_views,
      uniqueVisitors: row.unique_visitors,
      impressions: row.impressions,
      postsCount: row.posts_count,
      unavailable: row.unavailable || {},
      syncedAt: new Date(row.synced_at).toISOString(),
      posts: posts.rows.map((post) => ({
        urn: post.urn,
        publishedAt: new Date(post.published_at).toISOString(),
        text: post.text,
        url: post.url,
        mediaUrn: post.media_urn,
        impressions: post.impressions,
        clicks: post.clicks,
        likes: post.likes,
        comments: post.comments,
        reposts: post.reposts,
      })),
    }
  }

  // Replaces the month's metrics and posts in one go; pictures are only added.
  async function saveMonth(data) {
    const syncedAt = new Date().toISOString()

    if (!useDb()) {
      const { posts, images, ...month } = data
      memory.months.set(data.month, { ...month, syncedAt })
      memory.posts.set(data.month, posts)
      Object.entries(images || {}).forEach(([urn, image]) => memory.images.set(urn, image))
      return
    }

    await transaction(async (client) => {
      await client.query(
        `insert into linkedin_page_months
           (month, total_followers, new_followers, page_views, unique_visitors, impressions, posts_count, unavailable, synced_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (month) do update set
           total_followers = excluded.total_followers,
           new_followers = excluded.new_followers,
           page_views = excluded.page_views,
           unique_visitors = excluded.unique_visitors,
           impressions = excluded.impressions,
           posts_count = coalesce(excluded.posts_count, linkedin_page_months.posts_count),
           unavailable = excluded.unavailable,
           synced_at = excluded.synced_at`,
        [
          data.month,
          data.totalFollowers,
          data.newFollowers,
          data.pageViews,
          data.uniqueVisitors,
          data.impressions,
          data.postsCount,
          JSON.stringify(data.unavailable || {}),
          syncedAt,
        ],
      )

      // Keep the previous posts when LinkedIn could not list them this time.
      if (data.postsCount === null) return

      await client.query('delete from linkedin_page_posts where month = $1', [data.month])
      for (const post of data.posts) {
        await client.query(
          `insert into linkedin_page_posts
             (urn, month, published_at, text, url, media_urn, impressions, clicks, likes, comments, reposts, synced_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           on conflict (urn) do update set
             month = excluded.month, published_at = excluded.published_at, text = excluded.text,
             url = excluded.url, media_urn = excluded.media_urn, impressions = excluded.impressions,
             clicks = excluded.clicks, likes = excluded.likes, comments = excluded.comments,
             reposts = excluded.reposts, synced_at = excluded.synced_at`,
          [
            post.urn,
            data.month,
            post.publishedAt,
            post.text,
            post.url,
            post.mediaUrn,
            post.impressions,
            post.clicks,
            post.likes,
            post.comments,
            post.reposts,
            syncedAt,
          ],
        )
      }

      for (const [urn, image] of Object.entries(data.images || {})) {
        await client.query(
          `insert into linkedin_page_images (media_urn, content_type, data)
           values ($1, $2, $3)
           on conflict (media_urn) do update set
             content_type = excluded.content_type, data = excluded.data, fetched_at = now()`,
          [urn, image.contentType, image.bytes],
        )
      }
    })
  }

  async function hasImage(mediaUrn) {
    if (!useDb()) return memory.images.has(mediaUrn)
    const result = await query('select 1 from linkedin_page_images where media_urn = $1', [mediaUrn])
    return result.rowCount > 0
  }

  async function getImage(mediaUrn) {
    if (!useDb()) return memory.images.get(mediaUrn) || null
    const result = await query(
      'select content_type, data from linkedin_page_images where media_urn = $1',
      [mediaUrn],
    )
    const row = result.rows[0]
    return row ? { contentType: row.content_type, bytes: row.data } : null
  }

  async function getComment(monthKey) {
    if (!useDb()) return memory.comments.get(monthKey) || null
    const result = await query(
      `select c.text, c.updated_at, u.name as updated_by_name
       from linkedin_page_comments c left join app_users u on u.id = c.updated_by
       where c.month = $1`,
      [monthKey],
    )
    const row = result.rows[0]
    return row
      ? { text: row.text, updatedAt: new Date(row.updated_at).toISOString(), updatedByName: row.updated_by_name || '' }
      : null
  }

  async function saveComment(monthKey, text, userId) {
    if (!useDb()) {
      const comment = { text, updatedAt: new Date().toISOString(), updatedByName: '' }
      memory.comments.set(monthKey, comment)
      return comment
    }
    await query(
      `insert into linkedin_page_comments (month, text, updated_by)
       values ($1, $2, $3)
       on conflict (month) do update set text = excluded.text, updated_by = excluded.updated_by, updated_at = now()`,
      [monthKey, text, userId || null],
    )
    return getComment(monthKey)
  }

  return { getMonth, saveMonth, hasImage, getImage, getComment, saveComment }
}
