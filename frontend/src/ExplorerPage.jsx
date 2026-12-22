import React, { useState, useMemo } from 'react';
import { articleLocation, isLikelyGovDecisionArticle, scorePublicImpact } from './data.js';
import { FeedItem } from './Dashboard.jsx';
import { EXPLORER_CASES, EXPLORER_POLICIES, EXPLORER_HISTORY } from './explorerData.js';
import { enrichCase } from './utils/caseEngine.js';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  EXPLORER_HISTORY_NE,
  EXPLORER_POLICIES_NE,
  IMPACT_LABELS_NE,
  POLICY_STATUS_NE,
} from './i18n/dictionaries.js';

const CUSTOM_CASES_KEY = 'ncig_custom_cases_v1';

function readCustomCases() {
  try {
    const raw = localStorage.getItem(CUSTOM_CASES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readExplorerHashParams() {
  if (typeof window === 'undefined') return new URLSearchParams();
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  return new URLSearchParams(query);
}

export function ExplorerPage({ articles = [] }) {
  const { effectiveLang, isNe, formatNumber, formatDate, localizeArticle, translationCache, t } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [tab, setTab] = useState(() => {
    const tabParam = readExplorerHashParams().get('tab');
    return ['search', 'decisions', 'cases', 'policies', 'history'].includes(tabParam) ? tabParam : 'search';
  });
  const [expanded, setExpanded] = useState(false);

  const [expandedCase, setExpandedCase] = useState(() => readExplorerHashParams().get('case') || null);
  const [timelineOrder, setTimelineOrder] = useState('newest');
  const [customCases] = useState(readCustomCases);
  const [policyType, setPolicyType] = useState('domestic');

  const allCases = useMemo(() => [...EXPLORER_CASES, ...customCases], [customCases]);
  const enrichedCases = useMemo(
    () => allCases.map((c) => enrichCase(c, articles, { lang: effectiveLang, translationCache })),
    [allCases, articles, effectiveLang, translationCache]
  );

  const govDecisions = useMemo(() => {
    const rows = articles.filter(isLikelyGovDecisionArticle).map((a) => {
      const analysis = scorePublicImpact(`${a.title} ${a.description || ''}`, effectiveLang);
      return { article: localizeArticle(a), rawArticle: a, ...analysis };
    });
    rows.sort((a, b) => {
      const ta = new Date(a.rawArticle.date || 0).getTime();
      const tb = new Date(b.rawArticle.date || 0).getTime();
      return tb - ta;
    });
    return rows;
  }, [articles, effectiveLang, localizeArticle]);

  const impactStyle = useMemo(() => (isNe ? {
    positive: { ...IMPACT_LABELS_NE.positive, className: 'impact-pos' },
    negative: { ...IMPACT_LABELS_NE.negative, className: 'impact-neg' },
    mixed:    { ...IMPACT_LABELS_NE.mixed,    className: 'impact-mix' },
    unclear:  { ...IMPACT_LABELS_NE.unclear,  className: 'impact-unc' },
  } : {
    positive: { label: 'Likely positive for public', icon: '✓', className: 'impact-pos' },
    negative: { label: 'Likely negative for public', icon: '✗', className: 'impact-neg' },
    mixed:    { label: 'Mixed / trade-offs', icon: '◐', className: 'impact-mix' },
    unclear:  { label: 'Impact unclear from excerpt', icon: '?', className: 'impact-unc' },
  }), [isNe]);

  const runSearch = (rawInput, explicitTokens = null) => {
    const q = String(rawInput ?? query).trim();
    if (!q) return;
    const cleanQ = q.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, '').trim();
    if (!cleanQ) return;
    const tokens = explicitTokens || cleanQ.split(/\s+/).filter((tok) => tok.length >= 2 && !['show', 'news', 'in', 'reports', 'updates'].includes(tok));
    const searchTokens = tokens.length > 0 ? tokens : [cleanQ];

    const matched = articles.filter((a) => {
      const loc = localizeArticle(a);
      const hay = `${a.title || ''} ${a.description || ''} ${a.category || ''} ${a.province || ''} ${a.district || ''} ${a.source || ''} ${loc.title || ''} ${loc.description || ''} ${loc.categoryLabel || ''} ${loc.provinceLabel || ''} ${loc.districtLabel || ''}`.toLowerCase();
      if (hay.includes(cleanQ)) return true;
      return searchTokens.some((tok) => hay.includes(tok));
    });
    setResults({ query: q, articles: matched.slice(0, 50), total: matched.length });
  };

  const search = () => runSearch(query);

  const samples = isNe ? [
    { label: '🏛️ राजनीतिक समाचार', query: 'राजनीति', tokens: ['politics', 'राजनीति'] },
    { label: '🚨 विपद् प्रतिवेदन', query: 'विपद्', tokens: ['disaster', 'flood', 'earthquake', 'विपद्', 'बाढी', 'भूकम्प'] },
    { label: '💰 आर्थिक समाचार', query: 'अर्थतन्त्र', tokens: ['economy', 'budget', 'अर्थतन्त्र', 'बजेट'] },
    { label: '📍 बागमती प्रदेश', query: 'बागमती', tokens: ['bagmati', 'बागमती'] },
    { label: '🏥 स्वास्थ्य अपडेट', query: 'स्वास्थ्य', tokens: ['health', 'hospital', 'स्वास्थ्य'] },
    { label: '⚖️ मन्त्रिपरिषद् नीति', query: 'मन्त्रिपरिषद् नीति', tokens: ['cabinet', 'minister', 'policy', 'मन्त्रिपरिषद्', 'नीति'] },
  ] : [
    { label: '🏛️ Show political news', query: 'Show political news' },
    { label: '🚨 Disaster reports', query: 'Disaster reports' },
    { label: '💰 Economic news', query: 'Economic news' },
    { label: '📍 News in Bagmati', query: 'News in Bagmati' },
    { label: '🏥 Health updates', query: 'Health updates' },
    { label: '⚖️ cabinet minister policy', query: 'cabinet minister policy' },
  ];

  const activePolicies = isNe ? EXPLORER_POLICIES_NE : EXPLORER_POLICIES;
  const activeHistory = isNe ? EXPLORER_HISTORY_NE : EXPLORER_HISTORY;
  const totalPolicies = activePolicies.domestic.length + activePolicies.foreign.length;

  return (
    <div className="page">
      <div className="page-title">🔗 {t('nav.explorer')}</div>

      <div className="explorer-summary-row" style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        <div className="card" style={{ flex: 1, padding: '12px 16px', minWidth: 180, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: '1.8rem', opacity: 0.8 }}>📊</div>
          <div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-1)' }}>{formatNumber(articles.length)}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-3)' }}>{isNe ? 'कुल सूचीबद्ध लेख' : 'Total Indexed Articles'}</div>
          </div>
        </div>
        <div className="card" style={{ flex: 1, padding: '12px 16px', minWidth: 180, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: '1.8rem', opacity: 0.8 }}>🏛️</div>
          <div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--crimson)' }}>{formatNumber(govDecisions.length)}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-3)' }}>{isNe ? 'सरकारी निर्णय संकेत' : 'Government Signals'}</div>
          </div>
        </div>
        <div className="card" style={{ flex: 1, padding: '12px 16px', minWidth: 180, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: '1.8rem', opacity: 0.8 }}>📋</div>
          <div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-1)' }}>{formatNumber(totalPolicies)}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-3)' }}>{isNe ? 'निगरानी गरिएका नीति' : 'Tracked Policies'}</div>
          </div>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 20 }}>
        {[
          { id: 'search', label: isNe ? '🔍 खोजी' : '🔍 Search' },
          { id: 'decisions', label: isNe ? '🏛️ सरकारी निर्णय' : '🏛️ Gov Decisions' },
          { id: 'cases', label: isNe ? '⚖️ छानबिन प्रकरण' : '⚖️ Investigated Cases' },
          { id: 'policies', label: isNe ? '📋 नीति अनुगमन' : '📋 Policy Tracker' },
          { id: 'history', label: isNe ? '📜 नागरिक इतिहास' : '📜 Civic History' },
        ].map(({ id, label }) => (
          <button key={id} className={`tab-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'search' && (
        <>
          <div className="card mb-4">
            <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
              <input
                className="search-input"
                style={{ marginBottom: 0, flex: 1 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                placeholder={isNe ? 'मुख्य शब्द, वर्ग, प्रदेश, जिल्लाअनुसार लेख खोज्नुहोस्…' : 'Search articles by keyword, category, province, district…'}
              />
              <button
                onClick={search}
                style={{
                  padding: '9px 20px', background: 'linear-gradient(135deg,#3b82f6,#2563eb)',
                  border: 'none', borderRadius: 'var(--r)', color: 'white', fontWeight: 700,
                  cursor: 'pointer', whiteSpace: 'nowrap', fontSize: '0.82rem',
                }}
              >
                {isNe ? 'खोज्नुहोस् 🔍' : 'Search 🔍'}
              </button>
            </div>
            <div className="chips">
              {samples.map((s, i) => (
                <button
                  key={i}
                  className="chip"
                  onClick={() => {
                    setQuery(s.query);
                    runSearch(s.query, s.tokens || null);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {results && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">
                  {isNe
                    ? `📊 "${results.query}" का लागि ${formatNumber(results.total)} नतिजा`
                    : `📊 ${results.total} results for "${results.query}"`}
                </span>
                <span className="badge badge-blue">
                  {formatNumber(results.articles.length)} {isNe ? 'देखाइएको' : 'shown'}
                </span>
              </div>
              <div className="feed" style={{ maxHeight: 550 }}>
                {results.articles.length === 0
                  ? (
                    <div style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
                      {isNe ? 'कुनै नतिजा भेटिएन' : 'No results found'}
                    </div>
                  )
                  : results.articles.map((a) => <FeedItem key={a.id} article={a} />)}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'decisions' && (
        <>
          <div
            className="card mb-4"
            style={{
              borderTop: '3px solid #DC143C',
              background: 'linear-gradient(135deg, rgba(220,20,60,0.04), rgba(0,56,147,0.04))',
            }}
          >
            <div className="card-head">
              <span className="card-title">
                {isNe ? '🏛️ पछिल्ला सरकारी निर्णय र सार्वजनिक प्रभाव' : '🏛️ Latest government decisions & public impact'}
              </span>
              <span className="card-sub">
                {formatNumber(govDecisions.length)} {isNe ? 'प्रत्यक्ष फिड सामग्री' : 'items from live feeds'}
              </span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-3)', lineHeight: 1.65, marginBottom: 0 }}>
              {isNe ? (
                <>
                  सरकारी स्रोतहरू तथा मन्त्रिपरिषद्, मन्त्रालय, बजेट आदि उल्लेख भएका समाचारबाट संकलित।
                  <strong> प्रभाव संकेतहरू स्वचालित शब्द विश्लेषण मात्र हुन्</strong> — नीतिगत निष्कर्षका लागि सधैँ आधिकारिक सूचना हेर्नुहोस्।
                </>
              ) : (
                <>
                  Pulled from government-tagged sources and headlines that mention cabinet, ministries, budget, and similar signals.
                  <strong> Impact labels are automated keyword hints only</strong> — not policy analysis; always read the official source.
                </>
              )}
            </p>
          </div>

          <div className="decision-grid">
            {govDecisions.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-3)' }}>
                {isNe
                  ? 'अहिलेसम्म सरकारी निर्णयसम्बन्धी सामग्री भेटिएन। फिड ताजा गर्नुहोस् वा खोज ट्याब प्रयोग गर्नुहोस्।'
                  : 'No government-flavoured items yet. Refresh feeds or try the Search tab with “cabinet”, “budget”, or “ministry”.'}
              </div>
            ) : (
              <>
                {govDecisions.slice(0, expanded ? govDecisions.length : 5).map(({ article, rawArticle, impact, effectLine, posHits, negHits }) => {
                  const meta = impactStyle[impact] || impactStyle.unclear;
                  const loc = articleLocation(article, effectiveLang);
                  return (
                    <article key={article.id} className={`decision-card ${meta.className}`}>
                      <div className="decision-card-top">
                        <span
                          className={`impact-pill ${meta.className}`}
                          title={isNe ? 'शीर्षक र सारांशबाट स्वचालित संकेत' : 'Automated hint from headline + excerpt'}
                        >
                          <span className="impact-pill-icon">{meta.icon}</span>
                          {meta.label}
                        </span>
                        <time className="decision-date" dateTime={rawArticle.date}>
                          {formatDate(rawArticle.date, effectiveLang)} · {article.timeAgo}
                        </time>
                      </div>
                      <a className="decision-title" href={article.link || '#'} target="_blank" rel="noopener noreferrer">
                        {article.title}
                      </a>
                      <p className="decision-effect">{effectLine}</p>
                      {(article.description || '').trim() && (
                        <p className="decision-summary">{(article.description || '').slice(0, 220)}{(article.description || '').length > 220 ? '…' : ''}</p>
                      )}
                      <div className="decision-foot">
                        <span>📍 {loc}</span>
                        <span>📰 {article.source}</span>
                        <span className="decision-signal muted">
                          {isNe ? 'संकेत' : 'cues'} +{formatNumber(posHits)} / −{formatNumber(negHits)}
                        </span>
                      </div>
                    </article>
                  );
                })}
                {govDecisions.length > 5 && (
                  <button onClick={() => setExpanded((e) => !e)} className="btn-full">
                    {expanded
                      ? (isNe ? 'कम देखाउनुहोस्' : 'Show less')
                      : (isNe ? `सबै ${formatNumber(govDecisions.length)} सरकारी संकेत देखाउनुहोस्` : `Show all ${govDecisions.length} government signals`)}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {tab === 'cases' && (
        <div className="cases-grid">
          <div className="card case-intro-bar">
            <div>
              <strong>{isNe ? '⚖️ स्वतः अद्यावधिक हुने प्रकरण फाइलहरू' : '⚖️ Auto-Updating Case Dossiers'}</strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginLeft: 8 }}>
                {isNe
                  ? 'प्रत्यक्ष समाचारहरू स्वतः प्रत्येक प्रकरणको समयरेखामा निकाय, रकम र स्रोतसहित जोडिन्छन्।'
                  : 'Live English & Nepali articles automatically merge into each case timeline with extracted agencies, amounts & sources.'}
              </span>
            </div>
            <div className="case-order-toggle" role="group" aria-label={isNe ? 'समयरेखा क्रम' : 'Timeline sort order'}>
              <button
                type="button"
                className={`chip ${timelineOrder === 'newest' ? 'on' : ''}`}
                onClick={() => setTimelineOrder('newest')}
              >
                {isNe ? 'नयाँ पहिले' : 'Newest first'}
              </button>
              <button
                type="button"
                className={`chip ${timelineOrder === 'chronological' ? 'on' : ''}`}
                onClick={() => setTimelineOrder('chronological')}
              >
                {isNe ? 'कालक्रम अनुसार' : 'Chronological'}
              </button>
            </div>
          </div>

          {enrichedCases.map((c) => {
            const isOpen = expandedCase === c.id;
            const st = c.facts.activityStatus;
            const nodes = timelineOrder === 'newest' ? c.timelineData.newestFirst : c.timelineData.chronological;

            return (
              <div key={c.id} className="case-card">
                <div className="case-header">
                  <button
                    type="button"
                    className="case-toggle-area"
                    onClick={() => setExpandedCase(isOpen ? null : c.id)}
                    aria-expanded={isOpen}
                  >
                    <div className="case-chip-row">
                      <span className="case-status-pill" style={{ background: `${st.color}20`, color: st.color, border: `1px solid ${st.color}55` }}>
                        ● {st.label}
                      </span>
                      {c.matchedArticles.length > 0 && (
                        <span className="case-live-badge">
                          {isNe
                            ? `${formatNumber(c.matchedArticles.length)} प्रत्यक्ष रिपोर्ट · ${formatNumber(c.sourceCount)} स्रोत`
                            : `${c.matchedArticles.length} LIVE REPORT${c.matchedArticles.length === 1 ? '' : 'S'} · ${c.sourceCount} SOURCE${c.sourceCount === 1 ? '' : 'S'}`}
                        </span>
                      )}
                      {c.isCustom && <span className="case-custom-pill">{isNe ? 'तपाईंले निगरानी गर्नुभएको' : 'Tracked by you'}</span>}
                    </div>

                    <h2 className="case-title">{c.title}</h2>
                    <p className="case-summary">{c.summary}</p>
                    <p className="case-auto-line">↻ {c.autoSummaryLine}</p>
                  </button>

                  <div className="case-header-foot">
                    <button
                      type="button"
                      className="case-expand-cta"
                      onClick={() => setExpandedCase(isOpen ? null : c.id)}
                    >
                      {isOpen
                        ? (isNe ? 'विवरण बन्द गर्नुहोस् ✖' : 'Close Investigation ✖')
                        : (isNe ? 'पूर्ण विवरण खोल्नुहोस् ➔' : 'Open Full Dossier ➔')}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="case-body">
                    {(c.facts.agencies.length > 0 || c.facts.amounts.length > 0 || c.facts.locations.length > 0) && (
                      <div className="case-facts-grid">
                        {c.facts.agencies.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">{isNe ? 'पहिचान गरिएका निकाय र अदालत' : 'Agencies & Courts Detected'}</div>
                            <div className="case-fact-chips">
                              {c.facts.agencies.map((ag) => (
                                <span key={ag} className="case-fact-chip">{ag}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {c.facts.amounts.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">{isNe ? 'रकम तथा परिमाण' : 'Amounts & Quantities'}</div>
                            <div className="case-fact-chips">
                              {c.facts.amounts.map((am) => (
                                <span key={am} className="case-fact-chip amount">{am}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {c.facts.locations.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">{isNe ? 'उल्लेखित स्थानहरू' : 'Locations Mentioned'}</div>
                            <div className="case-fact-chips">
                              {c.facts.locations.map((loc) => (
                                <span key={loc} className="case-fact-chip">📍 {loc}</span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <h3 className="case-section-head">
                      {isNe
                        ? `एकीकृत प्रकरण समयरेखा (${formatNumber(c.timelineData.liveEventCount)} प्रत्यक्ष · ${formatNumber(c.timelineData.archiveEventCount)} अभिलेख)`
                        : `Unified Case Timeline (${c.timelineData.liveEventCount} live · ${c.timelineData.archiveEventCount} archive)`}
                    </h3>

                    <div className="case-timeline">
                      {nodes.map((node) => (
                        <div key={node.id} className={`case-node ${node.origin}`}>
                          <span className="case-node-dot" aria-hidden="true" />
                          <div className="case-node-head">
                            <span className="case-node-date">{node.date}</span>
                            <span className={`case-origin-pill ${node.origin}`}>
                              {node.origin === 'live'
                                ? (isNe
                                    ? `प्रत्यक्ष${node.sources.length > 1 ? ` · ${formatNumber(node.sources.length)} स्रोत` : ''}`
                                    : `LIVE${node.sources.length > 1 ? ` · ${node.sources.length} sources` : ''}`)
                                : (isNe ? 'अभिलेख' : 'ARCHIVE')}
                            </span>
                          </div>
                          <div className="case-node-text">{node.text}</div>
                          {node.summary && <div className="case-node-summary">{node.summary}</div>}
                          {node.links.length > 0 && (
                            <div className="case-node-links">
                              {node.links.map((lk, idx) => (
                                <a key={lk.id || idx} href={lk.url || '#'} target="_blank" rel="noopener noreferrer">
                                  {lk.source} {lk.timeAgo ? `(${lk.timeAgo})` : ''} ↗
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'policies' && (
        <div className="card">
          <div className="card-head" style={{ marginBottom: 16 }}>
            <span className="card-title">{isNe ? '📋 नीति अनुगमन केन्द्र' : '📋 Policy Tracking Hub'}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => setPolicyType('domestic')}
                className={`chip ${policyType === 'domestic' ? 'on' : ''}`}
                style={{ margin: 0, padding: '4px 12px', fontSize: '0.75rem' }}
              >
                {isNe ? '🇳🇵 आन्तरिक नीति' : '🇳🇵 Domestic'}
              </button>
              <button
                onClick={() => setPolicyType('foreign')}
                className={`chip ${policyType === 'foreign' ? 'on' : ''}`}
                style={{ margin: 0, padding: '4px 12px', fontSize: '0.75rem' }}
              >
                {isNe ? '🌐 वैदेशिक सम्बन्ध' : '🌐 Foreign Relations'}
              </button>
            </div>
          </div>

          <table className="tbl">
            <thead>
              <tr>
                <th>{isNe ? 'नीति शीर्षक' : 'Policy Title'}</th>
                <th>{isNe ? 'मन्त्रालय' : 'Ministry'}</th>
                <th>{isNe ? 'अवस्था' : 'Status'}</th>
                <th>{isNe ? 'प्रगति' : 'Progress'}</th>
              </tr>
            </thead>
            <tbody>
              {(activePolicies[policyType] || []).map((p, i) => (
                <tr key={i}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{p.title}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-4)', marginTop: 4 }}>{p.desc}</div>
                  </td>
                  <td className="muted small">{p.ministry}</td>
                  <td>
                    <span className={`badge ${
                      p.status === 'approved' || p.status === 'implementing' ? 'badge-green'
                        : p.status === 'ongoing' ? 'badge-blue' : 'badge-amber'
                    }`}>
                      {isNe ? (POLICY_STATUS_NE[p.status] || p.status) : p.status}
                    </span>
                  </td>
                  <td style={{ minWidth: 140 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div className="prog-bar" style={{ flex: 1 }}>
                        <div className="prog-fill" style={{ width: `${p.progress}%`, background: policyType === 'foreign' ? '#7c3aed' : '' }} />
                      </div>
                      <span className="smaller mono dim">{formatNumber(p.progress)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'history' && (
        <div className="history-grid" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card" style={{ background: 'linear-gradient(135deg, rgba(30,58,138,0.05), rgba(22,101,52,0.05))' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              {isNe ? '📜 राष्ट्रिय सुरक्षा तथा नागरिक कोसेढुङ्गाहरू' : '📜 National Security & Civic Milestones'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-3)', lineHeight: 1.5 }}>
              {isNe
                ? 'नेपालका सुरक्षा निकाय र राज्य संरचनाद्वारा गरिएका प्रमुख ऐतिहासिक हस्तक्षेप तथा संस्थागत विकासको समयरेखा।'
                : "A definitive timeline of crucial interventions and structural formations by Nepal's security apparatus and government bodies. Organized for accurate historical tracking."}
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {activeHistory.map((agency, i) => (
              <div key={i} className="card" style={{ borderTop: `4px solid ${agency.color}` }}>
                <h4 style={{ margin: '0 0 16px 0', color: agency.color }}>{agency.agency}</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {agency.events.map((evt, j) => (
                    <div key={j} style={{ position: 'relative', paddingLeft: 16, borderLeft: `2px solid ${agency.color}40` }}>
                      <div style={{ position: 'absolute', left: -5, top: 2, width: 8, height: 8, borderRadius: '50%', background: agency.color }} />
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--text-3)', marginBottom: 2 }}>{evt.year}</div>
                      <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>{evt.title}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-4)', lineHeight: 1.4 }}>{evt.text}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
