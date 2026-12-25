import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractReportedProgress,
  normalizeProjectSpec,
  scoreProjectArticle,
  buildProjectCoverageMap,
} from '../api/_lib/projectMatcher.js';
import { createSearchHandler } from '../api/search.js';
import { tokenizeTitle } from '../frontend/src/utils/clustering.js';

function makeMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; },
  };
}

describe('Project Matcher & Search Archive Suite', () => {
  it('extracts completion percentages accurately and rejects tax/financial percentages', () => {
    assert.deepEqual(
      extractReportedProgress('Tamakoshi V hydropower project reaches 30 percent completion'),
      { percent: 30, raw: '30%' }
    );
    assert.deepEqual(
      extractReportedProgress('सिद्धबाबा सुरुङ मार्गको भौतिक प्रगति ७० प्रतिशत पुग्यो'),
      { percent: 70, raw: '70%' }
    );
    assert.equal(
      extractReportedProgress('Govt hikes infrastructure tax by 5 percent in budget'),
      null
    );
    assert.equal(
      extractReportedProgress('Developer seeks 15 percent equity stake in hydropower company'),
      null
    );
  });

  it('blocks false-positive substrings, International articles, and excludeTerms', () => {
    const sunkoshi = normalizeProjectSpec({
      id: '30',
      name: 'Sunkoshi Marin Diversion',
      phrases: ['Sunkoshi Marin', 'Sunkoshi-Marin', 'सुनकोशी मरिण'],
      excludeTerms: ['submarine'],
    });
    const rani = normalizeProjectSpec({
      id: '31',
      name: 'Rani Jamara Kulariya',
      phrases: ['Rani Jamara', 'रानी जमरा'],
      excludeTerms: ['Iranian'],
    });
    const arun3 = normalizeProjectSpec({
      id: '3',
      name: 'Arun III Hydropower',
      phrases: ['Arun III', 'Arun-3', 'अरुण तेस्रो'],
      excludeTerms: ['Arunachal'],
    });

    assert.equal(
      scoreProjectArticle(sunkoshi, { title: 'Japan submarine push triggers naval debate', province: 'Bagmati' }),
      null
    );
    assert.equal(
      scoreProjectArticle(rani, { title: 'Iranian president speaks with Macron', province: 'Bagmati' }),
      null
    );
    assert.equal(
      scoreProjectArticle(arun3, { title: 'Border tensions rise in Arunachal Pradesh', province: 'National' }),
      null
    );
    assert.equal(
      scoreProjectArticle(arun3, { title: 'Arun III powerhouse reaches 65% completion', province: 'International' }),
      null
    );

    const good = scoreProjectArticle(arun3, {
      title: 'Arun III hydropower project reaches 65 percent physical progress',
      province: 'Province No. 1',
      date: new Date().toISOString(),
    });
    assert.ok(good && good.score >= 12);
    assert.equal(good.reportedProgress?.percent, 65);
  });

  it('matches bilingual Nepali headlines and deduplicates syndicated stories', () => {
    const specs = [
      normalizeProjectSpec({
        id: '13',
        name: 'Melamchi Water Supply',
        phrases: ['Melamchi Water Supply', 'Melamchi', 'मेलम्ची खानेपानी'],
        requireContextTerms: ['water', 'structure', 'खानेपानी', 'सुरुङ'],
      }),
      normalizeProjectSpec({
        id: '44',
        name: 'Pancheshwar Multipurpose',
        phrases: ['Pancheshwar', 'पञ्चेश्वर'],
      }),
    ];

    const articles = [
      { id: 'a1', title: 'Govt moves ahead with plans for additional structures at Melamchi', province: 'Bagmati', source: 'TKP', date: '2026-12-18T10:00:00Z' },
      { id: 'a2', title: 'Govt moves ahead with plans for additional structures at Melamchi - Setopati', province: 'Bagmati', source: 'Setopati', date: '2026-12-18T09:00:00Z' },
      { id: 'a3', title: 'पञ्चेश्वर बहुउद्देश्यीय आयोजनाको डीपीआर टुङ्ग्याउने सहमति', province: 'Sudurpashchim', source: 'OnlineKhabar', date: '2026-12-10T10:00:00Z' },
    ];

    const map = buildProjectCoverageMap(specs, articles);
    assert.equal(map['13'].totalMatched, 1, 'syndicated duplicate headlines should be deduped');
    assert.equal(map['44'].totalMatched, 1, 'Nepali phrase should match cleanly');
  });

  it('validates POST /api/search, serves cached batch coverage, and uses AND in GET ?match=all', async () => {
    let calls = 0;
    let lastSql = '';
    const mockDb = {
      async execute({ sql }) {
        calls += 1;
        lastSql = sql;
        return {
          rows: [
            {
              id: 'p1',
              title: 'Tamakoshi V hydropower project reaches 30 percent completion',
              description: 'Construction milestone in Dolakha.',
              source: 'New Business Age',
              link: 'https://example.com/tv',
              date: '2026-11-30T00:00:00Z',
              category: 'infrastructure',
              province: 'Bagmati',
              district: 'Dolakha',
            },
          ],
        };
      },
    };
    const handler = createSearchHandler({ getDb: () => mockDb });

    // Invalid JSON body -> 400
    const badRes = makeMockRes();
    await handler({ method: 'POST', body: '{bad json' }, badRes);
    assert.equal(badRes.statusCode, 400);

    // Valid batch coverage -> 200
    const okRes = makeMockRes();
    await handler({
      method: 'POST',
      body: { mode: 'projects', projects: [{ id: '45', name: 'Tamakoshi V', phrases: ['Tamakoshi V'] }] },
    }, okRes);
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.ok, true);
    assert.equal(okRes.body.byProject['45'].totalMatched, 1);
    assert.equal(okRes.body.byProject['45'].reportedProgress.percent, 30);

    // Second identical call hits cache
    const callsAfterFirst = calls;
    const cachedRes = makeMockRes();
    await handler({
      method: 'POST',
      body: { mode: 'projects', projects: [{ id: '45', name: 'Tamakoshi V', phrases: ['Tamakoshi V'] }] },
    }, cachedRes);
    assert.equal(cachedRes.body.cached, true);
    assert.equal(calls, callsAfterFirst);

    // GET ?match=all uses AND
    const getRes = makeMockRes();
    await handler({ method: 'GET', query: { q: 'Upper Tamakoshi', match: 'all' } }, getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.body.match, 'and');
    assert.ok(lastSql.includes(' AND '));
  });

  it('POST /api/search { mode: "timelines" } returns chronological multi-day archive timelines', async () => {
    const mockDb = {
      async execute() {
        return {
          rows: [
            { id: 't2', title: 'Siddhababa tunnel trial pushed to March', description: 'Latest update', source: 'Ratopati', link: 'https://example.com/2', date: '2026-12-22T00:00:00Z', category: 'infrastructure', province: 'Lumbini' },
            { id: 't1', title: 'Siddhababa tunnel reaches 70 percent progress', description: 'Earlier update', source: 'TKP', link: 'https://example.com/1', date: '2026-12-10T00:00:00Z', category: 'infrastructure', province: 'Lumbini' },
            { id: 't3', title: 'Unrelated road article', description: 'Noise', source: 'TKP', link: 'https://example.com/3', date: '2026-12-15T00:00:00Z', category: 'infrastructure', province: 'Lumbini' },
          ],
        };
      },
    };
    const handler = createSearchHandler({ getDb: () => mockDb });
    const res = makeMockRes();
    await handler({
      method: 'POST',
      body: { mode: 'timelines', topics: [{ id: 'cl-siddha', tokens: ['Siddhababa', 'tunnel'] }] },
    }, res);
    assert.equal(res.statusCode, 200);
    const tl = res.body.byTopic['cl-siddha'];
    assert.equal(tl.totalMatched, 2, 'unrelated headline must be rejected');
    assert.equal(tl.articles[0].id, 't1', 'oldest report must appear first');
    assert.equal(tl.articles[1].id, 't2', 'latest report must appear last');
    assert.equal(tl.spanDays, 12);
  });

  it('preserves Devanagari vowel marks (\\p{M}) and stems Nepali postpositions in tokenizeTitle', () => {
    const tokens = tokenizeTitle('मधेसका नवनियुक्त मुख्यमन्त्री सरोजकुमार यादवले लिए शपथ');
    assert.ok(tokens.includes('सरोजकुमार'), `expected सरोजकुमार in ${JSON.stringify(tokens)}`);
    assert.ok(tokens.includes('यादव'), `expected यादव in ${JSON.stringify(tokens)}`);
    const kcTokens = tokenizeTitle('डा. गोविन्द केसीको जीवनरक्षाको माग गर्दै चिकित्सकहरूको प्रदर्शन');
    assert.ok(kcTokens.includes('गोविन्द'), `expected गोविन्द in ${JSON.stringify(kcTokens)}`);
    assert.ok(kcTokens.includes('केसी'), `expected केसी in ${JSON.stringify(kcTokens)}`);
  });
});
