import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT_DIR, 'api');

describe('Vercel Serverless Handler Cap & Protected Files Guard', () => {
  it('keeps total root api/*.js serverless handlers <= 12 (exactly 12 with api/ai.js)', () => {
    const handlers = fs.readdirSync(API_DIR).filter((f) => f.endsWith('.js'));
    assert.ok(
      handlers.length <= 12,
      `Expected <= 12 serverless handlers in api/, found ${handlers.length}: ${handlers.join(', ')}`
    );
    assert.equal(
      handlers.length,
      12,
      `Expected 12 handlers (11 existing + api/ai.js), found ${handlers.length}: ${handlers.join(', ')}`
    );
    assert.ok(handlers.includes('ai.js'), 'Expected api/ai.js to exist');
  });

  it('exports default handler and createAiHandler from api/ai.js', async () => {
    const mod = await import('../api/ai.js');
    assert.equal(typeof mod.default, 'function', 'api/ai.js must export default handler');
    assert.equal(typeof mod.createAiHandler, 'function', 'api/ai.js must export createAiHandler');
  });

  it('preserves required existing serverless handlers and vercel.json lookup rewrite', () => {
    const requiredHandlers = [
      'ai.js',
      'articles-lookup.js',
      'articles.js',
      'clusters.js',
      'cron.js',
      'editor-auth.js',
      'health.js',
      'radio-status.js',
      'rss.js',
      'search.js',
      'sentiment.js',
      'sources.js',
    ];
    for (const file of requiredHandlers) {
      assert.ok(fs.existsSync(path.join(API_DIR, file)), `Missing expected handler api/${file}`);
    }

    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
    const lookupRewrite = (vercel.rewrites || []).find((r) => r.source === '/api/articles/lookup');
    assert.ok(lookupRewrite, 'vercel.json must preserve /api/articles/lookup rewrite');
    assert.equal(lookupRewrite.destination, '/api/articles-lookup');
  });
});
