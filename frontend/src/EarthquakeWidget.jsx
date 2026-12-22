import React, { useState, useEffect, useRef, useCallback } from 'react';

// USGS Earthquake API — free, no key needed
const USGS_URL = 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=3.5&latitude=28.3949&longitude=84.1240&maxradiuskm=700&limit=5&orderby=time';

function getMagColor(mag) {
  if (mag >= 6.0) return '#dc2626';
  if (mag >= 5.0) return '#ea580c';
  if (mag >= 4.0) return '#d97706';
  return '#65a30d';
}

function timeSince(ts) {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function EarthquakeWidget() {
  const [quakes, setQuakes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lastFetch, setLastFetch] = useState(null);
  const mountedRef = useRef(true);

  const fetchQuakes = useCallback(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(USGS_URL, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const list = (data.features || []).map(f => ({
        id: f.id,
        mag: Number.isFinite(f.properties?.mag) ? f.properties.mag : null,
        place: f.properties?.place || 'Unknown region',
        time: f.properties?.time,
        url: f.properties?.url || '#',
        depth: Number.isFinite(f.geometry?.coordinates?.[2]) ? f.geometry.coordinates[2] : null,
        lat: f.geometry?.coordinates?.[1],
        lng: f.geometry?.coordinates?.[0],
      }));
      if (!mountedRef.current) return;
      setQuakes(list);
      setError(false);
      setLastFetch(new Date());
    } catch (e) {
      clearTimeout(timer);
      console.warn('[EarthquakeWidget] fetch error:', e.message);
      if (mountedRef.current) setError(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchQuakes();
    const interval = setInterval(fetchQuakes, 5 * 60 * 1000); // refresh every 5 min
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [fetchQuakes]);

  const top = quakes[0];
  const hasAlert = top && Number.isFinite(top.mag) && top.mag >= 5.0;
  const fmtMag = (m) => Number.isFinite(m) ? `M${m.toFixed(1)}` : 'M?';
  const fmtDepth = (d) => Number.isFinite(d) ? `${d.toFixed(0)}km deep` : 'Depth N/A';

  return (
    <div className={`eq-widget ${hasAlert ? 'eq-alert' : ''}`}>
      <div className="eq-header" onClick={() => setExpanded(e => !e)}>
        <span className="eq-icon">{hasAlert ? '🚨' : '🌏'}</span>
        <div className="eq-title-block">
          <span className="eq-title">Seismic Monitor</span>
          {loading ? (
            <span className="eq-sub">Loading…</span>
          ) : error && !top ? (
            <span className="eq-sub">Feed unavailable</span>
          ) : top ? (
            <span className="eq-sub" style={{ color: getMagColor(top.mag ?? 0) }}>
              {fmtMag(top.mag)} · {top.place?.split(', ').pop() || 'Region'}
            </span>
          ) : (
            <span className="eq-sub">No recent activity</span>
          )}
        </div>
        <span className="eq-chevron">{expanded ? '▴' : '▾'}</span>
      </div>

      {expanded && (
        <div className="eq-list">
          {loading && <div className="eq-loading">Fetching seismic data…</div>}
          {!loading && error && quakes.length === 0 && (
            <div className="eq-empty">Feed unavailable — try refreshing.</div>
          )}
          {!loading && !error && quakes.length === 0 && (
            <div className="eq-empty">No earthquakes ≥ M3.5 in 700km radius recently</div>
          )}
          {quakes.map(q => (
            <a key={q.id} href={q.url} target="_blank" rel="noopener noreferrer" className="eq-item">
              <div className="eq-mag-badge" style={{ background: getMagColor(q.mag ?? 0) }}>
                {fmtMag(q.mag)}
              </div>
              <div className="eq-info">
                <div className="eq-place">{q.place}</div>
                <div className="eq-meta">
                  <span>⏱ {timeSince(q.time)}</span>
                  <span>↓ {fmtDepth(q.depth)}</span>
                </div>
              </div>
            </a>
          ))}
          {lastFetch && (
            <div className="eq-footer">
              USGS Live · Updated {lastFetch.toLocaleTimeString()}
              <button onClick={e => { e.stopPropagation(); fetchQuakes(); }} className="eq-refresh-btn">↻</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
