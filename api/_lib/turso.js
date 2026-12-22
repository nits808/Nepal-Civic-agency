import { createClient } from '@libsql/client';

let schemaPromise = null;
const translationSchemaPromises = new WeakMap();

export function getTursoConfig() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();

  if (!url) {
    throw new Error('Missing TURSO_DATABASE_URL environment variable');
  }
  if (!url.startsWith('file:') && !authToken) {
    throw new Error('Missing TURSO_AUTH_TOKEN environment variable');
  }
  return { url, authToken };
}

export function getTursoClient() {
  const { url, authToken } = getTursoConfig();
  return createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });
}

export async function ensureSchema(client) {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS articles (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        link        TEXT,
        description TEXT,
        category    TEXT DEFAULT 'politics',
        district    TEXT DEFAULT 'Kathmandu',
        province    TEXT DEFAULT 'Bagmati',
        date        TEXT,
        source      TEXT,
        feed_id     TEXT,
        feed_type   TEXT DEFAULT 'media',
        image_url   TEXT,
        og_image    TEXT,
        fetched_at  TEXT DEFAULT (datetime('now'))
      )
    `);
    await client.execute(`
      CREATE TABLE IF NOT EXISTS feed_status (
        feed_id    TEXT PRIMARY KEY,
        name       TEXT,
        type       TEXT,
        ok         INTEGER DEFAULT 0,
        count      INTEGER DEFAULT 0,
        last_fetch TEXT DEFAULT (datetime('now')),
        error      TEXT
      )
    `);
    await client.execute(`
      CREATE TABLE IF NOT EXISTS sources (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        type       TEXT DEFAULT 'media',
        tier       INTEGER DEFAULT 4,
        province   TEXT DEFAULT 'National',
        url        TEXT NOT NULL,
        fb         TEXT,
        website    TEXT,
        verified   INTEGER DEFAULT 0,
        status     TEXT DEFAULT 'active',
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);
    await client.execute('CREATE INDEX IF NOT EXISTS idx_articles_date ON articles(date DESC)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_articles_cat ON articles(category)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_articles_prov ON articles(province)');
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}

export async function ensureTranslationSchema(client) {
  if (!client || typeof client.execute !== 'function') {
    throw new Error('Invalid Turso/LibSQL client');
  }

  const cached = translationSchemaPromises.get(client);
  if (cached) return cached;

  const run = (async () => {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS article_translations (
        article_id     TEXT PRIMARY KEY,
        source_hash    TEXT NOT NULL,
        title_ne       TEXT NOT NULL,
        description_ne TEXT,
        provider       TEXT DEFAULT 'gemini',
        updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
      )
    `);

    // Safe migration if article_translations pre-existed without source_hash
    try {
      const info = await client.execute('PRAGMA table_info(article_translations)');
      const cols = new Set((info?.rows || []).map(r => r.name));
      if (cols.size > 0) {
        if (!cols.has('source_hash')) {
          await client.execute("ALTER TABLE article_translations ADD COLUMN source_hash TEXT NOT NULL DEFAULT ''");
        }
        if (!cols.has('provider')) {
          await client.execute("ALTER TABLE article_translations ADD COLUMN provider TEXT DEFAULT 'gemini'");
        }
        if (!cols.has('updated_at')) {
          await client.execute('ALTER TABLE article_translations ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0');
        }
      }
    } catch {
      // Ignore PRAGMA errors on lightweight/mock clients
    }
  })().catch((err) => {
    translationSchemaPromises.delete(client);
    throw err;
  });

  translationSchemaPromises.set(client, run);
  return run;
}
