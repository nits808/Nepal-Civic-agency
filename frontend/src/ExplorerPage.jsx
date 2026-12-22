import React, { useState, useMemo, useEffect } from 'react';
import { isLikelyGovDecisionArticle, scorePublicImpact } from './data.js';
import { FeedItem } from './Dashboard.jsx';
import { EXPLORER_CASES, EXPLORER_POLICIES, EXPLORER_HISTORY } from './explorerData.js';
import { clusterArticles } from './utils/clustering.js';
import { enrichCase, discoverEmergingCases } from './utils/caseEngine.js';
import { buildDeepLink } from './utils/socialPostEngine.js';
import { useModal } from './ModalContext.jsx';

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

function writeCustomCases(cases) {
  try {
    localStorage.setItem(CUSTOM_CASES_KEY, JSON.stringify(cases.slice(0, 20)));
  } catch {
    // ignore storage errors
  }
}

function readExplorerHashParams() {
  if (typeof window === 'undefined') return new URLSearchParams();
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  return new URLSearchParams(query);
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-NP', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function ExplorerPage({ articles = [] }) {
  const { openSocialPost } = useModal();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [tab, setTab] = useState(() => {
    const t = readExplorerHashParams().get('tab');
    return ['search', 'decisions', 'cases', 'policies', 'history'].includes(t) ? t : 'search';
  });
  const [expanded, setExpanded] = useState(false);

  // Scoped states for cases & policies
  const [expandedCase, setExpandedCase] = useState(() => readExplorerHashParams().get('case') || null);
  const [timelineOrder, setTimelineOrder] = useState('newest'); // newest | chronological
  const [customCases, setCustomCases] = useState(readCustomCases);
  const [policyType, setPolicyType] = useState('domestic');

  useEffect(() => {
    writeCustomCases(customCases);
  }, [customCases]);

  const allCases = useMemo(() => [...EXPLORER_CASES, ...customCases], [customCases]);
  const clusters = useMemo(() => clusterArticles(articles, { threshold: 0.32, maxItems: 300 }), [articles]);
  const enrichedCases = useMemo(
    () => allCases.map((c) => enrichCase(c, articles)),
    [allCases, articles]
  );
  const emergingCases = useMemo(
    () => discoverEmergingCases(articles, clusters, allCases),
    [articles, clusters, allCases]
  );

  const trackEmergingCase = (em) => {
    const next = {
      id: em.id.replace(/^em-/, 'custom-'),
      title: em.title,
      summary: em.summary,
      keywords: em.keywords,
      nepaliKeywords: [],
      entities: [],
      minScore: 2,
      isCustom: true,
      timeline: em.timeline || [],
    };
    setCustomCases((prev) => (prev.some((x) => x.title === next.title) ? prev : [next, ...prev]));
    setExpandedCase(next.id);
  };

  const removeCustomCase = (id) => {
    setCustomCases((prev) => prev.filter((x) => x.id !== id));
    if (expandedCase === id) setExpandedCase(null);
  };

  const govDecisions = useMemo(() => {
    const rows = articles.filter(isLikelyGovDecisionArticle).map((a) => {
      const analysis = scorePublicImpact(`${a.title} ${a.description || ''}`);
      return { article: a, ...analysis };
    });
    rows.sort((a, b) => {
      const ta = new Date(a.article.date || 0).getTime();
      const tb = new Date(b.article.date || 0).getTime();
      return tb - ta;
    });
    return rows;
  }, [articles]);

  const impactStyle = {
    positive: { label: 'Likely positive for public', icon: '✓', className: 'impact-pos' },
    negative: { label: 'Likely negative for public', icon: '✗', className: 'impact-neg' },
    mixed: { label: 'Mixed / trade-offs', icon: '◐', className: 'impact-mix' },
    unclear: { label: 'Impact unclear from excerpt', icon: '?', className: 'impact-unc' },
  };

  const runSearch = (rawInput) => {
    const q = String(rawInput ?? query).trim();
    if (!q) return;
    const cleanQ = q.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, '').trim();
    if (!cleanQ) return;
    const tokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2 && !['show','news','in','reports','updates'].includes(t));
    const searchTokens = tokens.length > 0 ? tokens : [cleanQ];

    const matched = articles.filter((a) => {
      const hay = `${a.title || ''} ${a.description || ''} ${a.category || ''} ${a.province || ''} ${a.district || ''} ${a.source || ''}`.toLowerCase();
      if (hay.includes(cleanQ)) return true;
      return searchTokens.some((tok) => hay.includes(tok));
    });
    setResults({ query: q, articles: matched.slice(0, 50), total: matched.length });
  };

  const search = () => runSearch(query);

  const samples = [
    '🏛️ Show political news',
    '🚨 Disaster reports',
    '💰 Economic news',
    '📍 News in Bagmati',
    '🏥 Health updates',
    '⚖️ cabinet minister policy',
  ];

  const totalPolicies = EXPLORER_POLICIES.domestic.length + EXPLORER_POLICIES.foreign.length;

  return (
    <div className="page">
      <div className="page-title">🔗 Policy & News Explorer</div>

      {/* ── Progressive Summary Header ───────────────────────── */}
      <div className="explorer-summary-row" style={{ display:'flex', gap:10, marginBottom:16, flexWrap:'wrap' }}>
        <div className="card" style={{ flex:1, padding:'12px 16px', minWidth:180, display:'flex', alignItems:'center', gap:12 }}>
          <div style={{ fontSize:'1.8rem', opacity:0.8 }}>📊</div>
          <div>
            <div style={{ fontSize:'1.2rem', fontWeight:800, color:'var(--text-1)' }}>{articles.length}</div>
            <div style={{ fontSize:'0.7rem', color:'var(--text-3)' }}>Total Indexed Articles</div>
          </div>
        </div>
        <div className="card" style={{ flex:1, padding:'12px 16px', minWidth:180, display:'flex', alignItems:'center', gap:12 }}>
          <div style={{ fontSize:'1.8rem', opacity:0.8 }}>🏛️</div>
          <div>
            <div style={{ fontSize:'1.2rem', fontWeight:800, color:'var(--crimson)' }}>{govDecisions.length}</div>
            <div style={{ fontSize:'0.7rem', color:'var(--text-3)' }}>Government Signals</div>
          </div>
        </div>
        <div className="card" style={{ flex:1, padding:'12px 16px', minWidth:180, display:'flex', alignItems:'center', gap:12 }}>
          <div style={{ fontSize:'1.8rem', opacity:0.8 }}>📋</div>
          <div>
            <div style={{ fontSize:'1.2rem', fontWeight:800, color:'var(--text-1)' }}>{totalPolicies}</div>
            <div style={{ fontSize:'0.7rem', color:'var(--text-3)' }}>Tracked Policies</div>
          </div>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 20 }}>
        {[
          { id: 'search', label: '🔍 Search' },
          { id: 'decisions', label: '🏛️ Gov Decisions' },
          { id: 'cases', label: '⚖️ Investigated Cases' },
          { id: 'policies', label: '📋 Policy Tracker' },
          { id: 'history', label: '📜 Civic History' }
        ].map(({ id, label }) => (
          <button key={id} className={`tab-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {/* ──────────────────────────────────────────────────────────
          TAB: SEARCH
          ────────────────────────────────────────────────────────── */}
      {tab === 'search' && (
        <>
          <div className="card mb-4">
            <div style={{display:'flex',gap:10,marginBottom:12}}>
              <input className="search-input" style={{marginBottom:0,flex:1}}
                value={query} onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key==='Enter' && search()}
                placeholder="Search articles by keyword, category, province, district…"/>
              <button onClick={search} style={{
                padding:'9px 20px',background:'linear-gradient(135deg,#3b82f6,#2563eb)',
                border:'none',borderRadius:'var(--r)',color:'white',fontWeight:700,
                cursor:'pointer',whiteSpace:'nowrap',fontSize:'0.82rem',
              }}>Search 🔍</button>
            </div>
            <div className="chips">
              {samples.map((s,i) => (
                <button key={i} className="chip" onClick={() => {
                  const q = s.replace(/^[^\s]+\s+/, '');
                  setQuery(q);
                  runSearch(q);
                }}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {results && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">
                  📊 {results.total} results for "{results.query}"
                </span>
                <span className="badge badge-blue">{results.articles.length} shown</span>
              </div>
              <div className="feed" style={{maxHeight:550}}>
                {results.articles.length === 0
                  ? <div style={{textAlign:'center',padding:'40px 0',color:'#64748b'}}>No results found</div>
                  : results.articles.map(a => <FeedItem key={a.id} article={a} />)
                }
              </div>
            </div>
          )}
        </>
      )}

      {/* ──────────────────────────────────────────────────────────
          TAB: GOV DECISIONS
          ────────────────────────────────────────────────────────── */}
      {tab === 'decisions' && (
        <>
          <div className="card mb-4" style={{
            borderTop: '3px solid #DC143C',
            background: 'linear-gradient(135deg, rgba(220,20,60,0.04), rgba(0,56,147,0.04))',
          }}>
            <div className="card-head">
              <span className="card-title">🏛️ Latest government decisions & public impact</span>
              <span className="card-sub">{govDecisions.length} items from live feeds</span>
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-3)', lineHeight: 1.65, marginBottom: 0 }}>
              Pulled from government-tagged sources and headlines that mention cabinet, ministries, budget, and similar signals.
              <strong> Impact labels are automated keyword hints only</strong> — not policy analysis; always read the official source.
            </p>
          </div>

          <div className="decision-grid">
            {govDecisions.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-3)' }}>
                No government-flavoured items yet. Refresh feeds or try the Search tab with “cabinet”, “budget”, or “ministry”.
              </div>
            ) : (
              <>
                {govDecisions.slice(0, expanded ? govDecisions.length : 5).map(({ article, impact, effectLine, posHits, negHits }) => {
                  const meta = impactStyle[impact] || impactStyle.unclear;
                const loc = [article.district, article.province].filter(Boolean).join(', ') || 'Nepal';
                return (
                  <article key={article.id} className={`decision-card ${meta.className}`}>
                    <div className="decision-card-top">
                      <span className={`impact-pill ${meta.className}`} title="Automated hint from headline + excerpt">
                        <span className="impact-pill-icon">{meta.icon}</span>
                        {meta.label}
                      </span>
                      <time className="decision-date" dateTime={article.date}>
                        {formatShortDate(article.date)} · {article.timeAgo}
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
                        cues +{posHits} / −{negHits}
                      </span>
                    </div>
                  </article>
                );
               })}
               {govDecisions.length > 5 && (
                 <button onClick={() => setExpanded(e => !e)} className="btn-full">
                   {expanded ? 'Show less' : `Show all ${govDecisions.length} government signals`}
                 </button>
               )}
              </>
            )}
          </div>
        </>
      )}

      {/* ──────────────────────────────────────────────────────────
          TAB: INVESTIGATED CASES (AUTO-UPDATING LIVE INTELLIGENCE)
          ────────────────────────────────────────────────────────── */}
      {tab === 'cases' && (
        <div className="cases-grid">
          <div className="card case-intro-bar">
            <div>
              <strong>⚖️ Auto-Updating Case Dossiers</strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-3)', marginLeft: 8 }}>
                Live English &amp; Nepali articles automatically merge into each case timeline with extracted agencies, amounts &amp; sources.
              </span>
            </div>
            <div className="case-order-toggle" role="group" aria-label="Timeline sort order">
              <button
                type="button"
                className={`chip ${timelineOrder === 'newest' ? 'on' : ''}`}
                onClick={() => setTimelineOrder('newest')}
              >
                Newest first
              </button>
              <button
                type="button"
                className={`chip ${timelineOrder === 'chronological' ? 'on' : ''}`}
                onClick={() => setTimelineOrder('chronological')}
              >
                Chronological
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
                          {c.matchedArticles.length} LIVE REPORT{c.matchedArticles.length === 1 ? '' : 'S'} · {c.sourceCount} SOURCE{c.sourceCount === 1 ? '' : 'S'}
                        </span>
                      )}
                      {c.isCustom && <span className="case-custom-pill">Tracked by you</span>}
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
                      {isOpen ? 'Close Investigation ✖' : 'Open Full Dossier ➔'}
                    </button>
                    <div className="case-header-actions">
                      <button
                        type="button"
                        className="chip"
                        onClick={() => openSocialPost({
                          kind: 'case',
                          id: c.id,
                          title: `${c.title} — ${st.label}`,
                          summary: c.autoSummaryLine,
                          bullets: nodes.slice(0, 3).map((n) => `${n.date}: ${n.text}`),
                          category: 'law',
                          source: c.matchedArticles[0]?.source || 'Archive + Live Feed',
                          url: buildDeepLink({ kind: 'case', id: c.id }),
                        })}
                      >
                        📣 Share Update
                      </button>
                      {c.isCustom && (
                        <button type="button" className="chip" onClick={() => removeCustomCase(c.id)}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {isOpen && (
                  <div className="case-body">
                    {/* Auto-Extracted Case Snapshot */}
                    {(c.facts.agencies.length > 0 || c.facts.amounts.length > 0 || c.facts.locations.length > 0) && (
                      <div className="case-facts-grid">
                        {c.facts.agencies.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">Agencies &amp; Courts Detected</div>
                            <div className="case-fact-chips">
                              {c.facts.agencies.map((ag) => (
                                <span key={ag} className="case-fact-chip">{ag}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {c.facts.amounts.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">Amounts &amp; Quantities</div>
                            <div className="case-fact-chips">
                              {c.facts.amounts.map((am) => (
                                <span key={am} className="case-fact-chip amount">{am}</span>
                              ))}
                            </div>
                          </div>
                        )}
                        {c.facts.locations.length > 0 && (
                          <div className="case-fact-box">
                            <div className="case-fact-lbl">Locations Mentioned</div>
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
                      Unified Case Timeline ({c.timelineData.liveEventCount} live · {c.timelineData.archiveEventCount} archive)
                    </h3>

                    <div className="case-timeline">
                      {nodes.map((node) => (
                        <div key={node.id} className={`case-node ${node.origin}`}>
                          <span className="case-node-dot" aria-hidden="true" />
                          <div className="case-node-head">
                            <span className="case-node-date">{node.date}</span>
                            <span className={`case-origin-pill ${node.origin}`}>
                              {node.origin === 'live'
                                ? `LIVE${node.sources.length > 1 ? ` · ${node.sources.length} sources` : ''}`
                                : 'ARCHIVE'}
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

          {/* Emerging High-Coverage Cases Discovery */}
          {emergingCases.length > 0 && (
            <div className="card case-emerging-section">
              <div className="card-head">
                <span className="card-title">🛰️ Emerging Cases Detected in Live News</span>
                <span className="card-sub">Multi-source investigative stories not yet tracked</span>
              </div>
              <div className="case-emerging-grid">
                {emergingCases.map((em) => (
                  <div key={em.id} className="case-emerging-card">
                    <div className="case-emerging-meta">
                      {em.sourceCount} sources · {em.articleCount} articles
                    </div>
                    <div className="case-emerging-title">{em.title}</div>
                    <div className="case-emerging-kws">
                      {em.keywords.map((kw) => (
                        <span key={kw} className="case-fact-chip">{kw}</span>
                      ))}
                    </div>
                    <button type="button" className="btn btn-primary" onClick={() => trackEmergingCase(em)}>
                      + Track Case
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────
          TAB: POLICY TRACKER
          ────────────────────────────────────────────────────────── */}
      {tab === 'policies' && (
        <div className="card">
          <div className="card-head" style={{ marginBottom: 16 }}>
            <span className="card-title">📋 Policy Tracking Hub</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setPolicyType('domestic')} 
                      className={`chip ${policyType === 'domestic' ? 'on' : ''}`} 
                      style={{ margin: 0, padding: '4px 12px', fontSize: '0.75rem' }}>🇳🇵 Domestic</button>
              <button onClick={() => setPolicyType('foreign')} 
                      className={`chip ${policyType === 'foreign' ? 'on' : ''}`} 
                      style={{ margin: 0, padding: '4px 12px', fontSize: '0.75rem' }}>🌐 Foreign Relations</button>
            </div>
          </div>

          <table className="tbl">
            <thead><tr><th>Policy Title</th><th>Ministry</th><th>Status</th><th>Progress</th></tr></thead>
            <tbody>
              {(EXPLORER_POLICIES[policyType] || []).map((p,i) => (
                <tr key={i}>
                  <td>
                    <div style={{fontWeight:600}}>{p.title}</div>
                    <div style={{fontSize:'0.7rem', color:'var(--text-4)', marginTop: 4}}>{p.desc}</div>
                  </td>
                  <td className="muted small">{p.ministry}</td>
                  <td>
                    <span className={`badge ${
                      p.status==='approved'||p.status==='implementing' ? 'badge-green' :
                      p.status==='ongoing' ? 'badge-blue' : 'badge-amber'
                    }`}>{p.status}</span>
                  </td>
                  <td style={{minWidth:140}}>
                    <div style={{display:'flex',alignItems:'center',gap:8}}>
                      <div className="prog-bar" style={{flex:1}}>
                        <div className="prog-fill" style={{width:`${p.progress}%`, background: policyType === 'foreign' ? '#7c3aed' : ''}}/>
                      </div>
                      <span className="smaller mono dim">{p.progress}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────
          TAB: CIVIC HISTORY
          ────────────────────────────────────────────────────────── */}
      {tab === 'history' && (
        <div className="history-grid" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card" style={{ background: 'linear-gradient(135deg, rgba(30,58,138,0.05), rgba(22,101,52,0.05))' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              📜 National Security & Civic Milestones
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-3)', lineHeight: 1.5 }}>
              A definitive timeline of crucial interventions and structural formations by Nepal's security apparatus and government bodies. Organized for accurate historical tracking.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {EXPLORER_HISTORY.map((agency, i) => (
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
