import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  formatMagnitude,
  formatSeismicDepth,
  formatSeismicPlace,
  formatTimeAgo,
  formatTime,
} from './i18n/formatters.js';

const USGS_URL = 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=3.5&latitude=28.3949&longitude=84.1240&maxradiuskm=700&limit=5&orderby=time';

function getMagColor(mag) {
  if (mag >= 6.0) return '#dc2626';
  if (mag >= 5.0) return '#ea580c';
  if (mag >= 4.0) return '#d97706';
  return '#65a30d';
}

export default function EarthquakeWidget() {
  const { effectiveLang, isNe, t } = useLanguage();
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
      const list = (data.features || []).map((f) => ({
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
    const interval = setInterval(fetchQuakes, 5 * 60 * 1000);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [fetchQuakes]);

  const top = quakes[0];
  const hasAlert = top && Number.isFinite(top.mag) && top.mag >= 5.0;
  const topRegionRaw = top?.place?.split(', ').pop() || 'Region';
  const topRegionDisplay = formatSeismicPlace(topRegionRaw, effectiveLang);

  return (
    <div className={`eq-widget ${hasAlert ? 'eq-alert' : ''}`}>
      <div className="eq-header" onClick={() => setExpanded((e) => !e)}>
        <span className="eq-icon">{hasAlert ? '🚨' : '🌏'}</span>
        <div className="eq-title-block">
          <span className="eq-title">{t('seismicMonitor')}</span>
          {loading ? (
            <span className="eq-sub">{t('loading')}</span>
          ) : error && !top ? (
            <span className="eq-sub">{isNe ? 'डेटा उपलब्ध छैन' : 'Feed unavailable'}</span>
          ) : top ? (
            <span className="eq-sub" style={{ color: getMagColor(top.mag ?? 0) }}>
              {formatMagnitude(top.mag, effectiveLang)} · {topRegionDisplay}
            </span>
          ) : (
            <span className="eq-sub">{isNe ? 'कुनै हालको कम्पन छैन' : 'No recent activity'}</span>
          )}
        </div>
        <span className="eq-chevron">{expanded ? '▴' : '▾'}</span>
      </div>

      {expanded && (
        <div className="eq-list">
          {loading && <div className="eq-loading">{isNe ? 'भूकम्प विवरण तानिँदैछ…' : 'Fetching seismic data…'}</div>}
          {!loading && error && quakes.length === 0 && (
            <div className="eq-empty">{isNe ? 'डेटा उपलब्ध छैन — पुन: ताजा गर्नुहोस्।' : 'Feed unavailable — try refreshing.'}</div>
          )}
          {!loading && !error && quakes.length === 0 && (
            <div className="eq-empty">
              {isNe
                ? 'हाल ७०० कि.मि. भित्र ३.५ म्याग्निच्युडमाथिका भूकम्प छैनन्'
                : 'No earthquakes ≥ M3.5 in 700km radius recently'}
            </div>
          )}
          {quakes.map((q) => (
            <a key={q.id} href={q.url} target="_blank" rel="noopener noreferrer" className="eq-item">
              <div className="eq-mag-badge" style={{ background: getMagColor(q.mag ?? 0) }}>
                {formatMagnitude(q.mag, effectiveLang)}
              </div>
              <div className="eq-info">
                <div className="eq-place">{formatSeismicPlace(q.place, effectiveLang)}</div>
                <div className="eq-meta">
                  <span>⏱ {formatTimeAgo(q.time, effectiveLang)}</span>
                  <span>↓ {formatSeismicDepth(q.depth, effectiveLang)}</span>
                </div>
              </div>
            </a>
          ))}
          {lastFetch && (
            <div className="eq-footer">
              {isNe
                ? `यूएसजीएस प्रत्यक्ष · अद्यावधिक ${formatTime(lastFetch, 'ne', { includeSeconds: true })}`
                : `USGS Live · Updated ${formatTime(lastFetch, 'en', { includeSeconds: true })}`}
              <button onClick={(e) => { e.stopPropagation(); fetchQuakes(); }} className="eq-refresh-btn">↻</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
