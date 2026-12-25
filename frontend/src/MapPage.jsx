/**
 * MapPage.jsx — Nepal Intelligence Map v5
 * Supports Province Map, District Map (77 districts), and keyless Esri Live Tiles.
 * All three modes share global category filtering, theme-aware styling, and normalized district aliases.
 */
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { PROVINCES, CAT_COLORS, CAT_ICONS } from './data.js';
import { DIST_MAP as DIST_PROVINCE } from './config/geography.js';
import {
  NEPAL_MAP_VIEWBOX,
  NEPAL_PROVINCE_PATHS,
  NEPAL_PROVINCE_CENTROIDS,
} from './nepalMapPaths.js';
import { NEPAL_DISTRICT_PATHS, NEPAL_DISTRICT_CENTROIDS } from './nepalDistrictPaths.js';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  localizeCategory,
  localizeDistrict,
  localizeProvince,
} from './i18n/translator.js';
import { PROVINCE_CAPITALS_NE } from './i18n/dictionaries.js';

delete L.Icon.Default.prototype._getIconUrl;

const PROV_COLOR = Object.fromEntries(PROVINCES.map((p) => [p.name, p.color]));

const PROV_CODE_NE = {
  P1: 'प्र१',
  P2: 'प्र२',
  P3: 'प्र३',
  P4: 'प्र४',
  P5: 'प्र५',
  P6: 'प्र६',
  P7: 'प्र७',
};

const DISTRICT_ALIASES = {
  janakpur: 'Dhanusha',
  birgunj: 'Parsa',
  biratnagar: 'Morang',
  pokhara: 'Kaski',
  hetauda: 'Makwanpur',
  deukhuri: 'Dang',
  birendranagar: 'Surkhet',
  godawari: 'Kailali',
  dharan: 'Sunsari',
  itahari: 'Sunsari',
  butwal: 'Rupandehi',
  bhairahawa: 'Rupandehi',
  nepalgunj: 'Banke',
  dhangadhi: 'Kailali',
  bharatpur: 'Chitwan',
  patan: 'Lalitpur',
};

function normalizeDistrict(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (DIST_PROVINCE[trimmed]) return trimmed;
  const lower = trimmed.toLowerCase();
  if (DISTRICT_ALIASES[lower]) return DISTRICT_ALIASES[lower];
  const matched = Object.keys(DIST_PROVINCE).find((d) => d.toLowerCase() === lower);
  return matched || null;
}

const DIST_COORDS = {
  Taplejung: [27.35, 87.67], Panchthar: [27.20, 87.77], Ilam: [26.91, 87.92],
  Jhapa: [26.64, 87.86], Morang: [26.67, 87.35], Sunsari: [26.73, 87.16],
  Dhankuta: [27.00, 87.35], Terhathum: [27.12, 87.55], Sankhuwasabha: [27.45, 87.28],
  Solukhumbu: [27.70, 86.60], Bhojpur: [27.17, 87.05], Okhaldhunga: [27.30, 86.51],
  Khotang: [27.02, 86.84], Udayapur: [26.90, 86.58],
  Saptari: [26.60, 86.76], Siraha: [26.65, 86.20], Dhanusha: [26.82, 85.93],
  Mahottari: [26.63, 85.73], Sarlahi: [26.76, 85.39], Rautahat: [26.79, 85.06],
  Bara: [27.02, 85.00], Parsa: [27.18, 84.86],
  Sindhuli: [27.25, 85.97], Ramechhap: [27.40, 86.13], Dolakha: [27.63, 86.07],
  Sindhupalchok: [27.95, 85.68], Kavrepalanchok: [27.55, 85.58], Lalitpur: [27.67, 85.32],
  Bhaktapur: [27.67, 85.43], Kathmandu: [27.71, 85.32], Nuwakot: [28.00, 85.17],
  Rasuwa: [28.24, 85.29], Dhading: [27.86, 84.90], Makwanpur: [27.43, 84.99], Chitwan: [27.53, 84.36],
  Gorkha: [28.23, 84.62], Manang: [28.80, 83.96], Mustang: [29.18, 83.77],
  Myagdi: [28.37, 83.56], Kaski: [28.22, 83.98], Lamjung: [28.14, 84.40],
  Tanahun: [27.93, 84.36], Nawalpur: [27.71, 84.16], Syangja: [28.02, 83.77],
  Parbat: [28.23, 83.68], Baglung: [28.27, 83.57],
  Gulmi: [28.06, 83.27], Palpa: [27.86, 83.55], Arghakhanchi: [27.93, 83.19],
  Kapilvastu: [27.60, 83.06], Rupandehi: [27.49, 83.44], Nawalparasi: [27.67, 83.68],
  Pyuthan: [28.07, 82.76], Rolpa: [28.23, 82.65], 'Rukum East': [28.59, 82.62], Dang: [28.06, 82.27],
  Banke: [28.00, 81.62], Bardiya: [28.32, 81.34],
  Dolpa: [29.10, 82.91], Mugu: [29.72, 82.24], Humla: [29.93, 81.82],
  Jumla: [29.28, 82.18], Kalikot: [29.15, 81.62], Dailekh: [28.85, 81.73],
  Jajarkot: [28.70, 82.19], 'Rukum West': [28.63, 82.45], Salyan: [28.38, 82.16], Surkhet: [28.60, 81.62],
  Kailali: [28.72, 80.93], Achham: [29.10, 81.27], Doti: [29.27, 80.99],
  Bajhang: [29.61, 81.27], Bajura: [29.50, 81.59], Kanchanpur: [28.89, 80.34],
  Dadeldhura: [29.30, 80.59], Baitadi: [29.43, 80.55], Darchula: [29.84, 80.56],
};

// Free, keyless Esri ArcGIS tiles (note ArcGIS uses {z}/{y}/{x} order).
const TOPO_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
const NOLABEL_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const NEPAL_BOUNDS = [[26.32, 80.02], [30.48, 88.24]];

function formatIncidentWord(count, isNe) {
  if (isNe) return 'घटना';
  return count === 1 ? 'incident' : 'incidents';
}

export function MapPage({ articles = [] }) {
  const { effectiveLang, isNe, formatNumber, localizeArticle, t } = useLanguage();
  const mapRef = useRef(null);
  const leafRef = useRef(null);
  const tileRef = useRef(null);

  const [selected, setSelected] = useState(null);
  const [catFilter, setCatFilter] = useState('all');
  const [viewMode, setViewMode] = useState('volume');
  const [hovered, setHovered] = useState(null);
  const [svgMode, setSvgMode] = useState('district');

  // Track active theme so SVG map labels & backgrounds stay crisp in both dark and light modes.
  const [isDarkTheme, setIsDarkTheme] = useState(() => (
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
  ));
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const sync = () => setIsDarkTheme(document.documentElement.getAttribute('data-theme') === 'dark');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  // Build full district statistics with alias normalization.
  const allDistStats = useMemo(() => {
    const stats = {};
    Object.keys(DIST_PROVINCE).forEach((d) => {
      stats[d] = { total: 0, byCategory: {}, topCategory: null, articles: [] };
    });
    articles.forEach((a) => {
      const dist = normalizeDistrict(a.district);
      if (!dist || !stats[dist]) return;
      stats[dist].total += 1;
      const cat = a.category || 'other';
      stats[dist].byCategory[cat] = (stats[dist].byCategory[cat] || 0) + 1;
      stats[dist].articles.push(a);
    });
    Object.values(stats).forEach((s) => {
      const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1])[0];
      s.topCategory = top?.[0] || null;
    });
    return stats;
  }, [articles]);

  // Filtered district statistics responding to the global category filter across ALL map modes.
  const distStats = useMemo(() => {
    if (catFilter === 'all') return allDistStats;
    const stats = {};
    Object.entries(allDistStats).forEach(([d, s]) => {
      const filteredArts = s.articles.filter((a) => a.category === catFilter);
      const count = filteredArts.length;
      stats[d] = {
        total: count,
        byCategory: count > 0 ? { [catFilter]: count } : {},
        topCategory: count > 0 ? catFilter : null,
        articles: filteredArts,
      };
    });
    return stats;
  }, [allDistStats, catFilter]);

  const maxDist = Math.max(...Object.values(distStats).map((s) => s.total), 1);

  const allProvStats = useMemo(() => {
    const stats = {};
    PROVINCES.forEach((p) => { stats[p.name] = { total: 0, byCategory: {}, topCategory: null, articles: [] }; });
    Object.entries(allDistStats).forEach(([d, s]) => {
      const prov = DIST_PROVINCE[d];
      if (!prov || !stats[prov]) return;
      stats[prov].total += s.total;
      stats[prov].articles.push(...s.articles);
      Object.entries(s.byCategory).forEach(([cat, n]) => {
        stats[prov].byCategory[cat] = (stats[prov].byCategory[cat] || 0) + n;
      });
    });
    PROVINCES.forEach((p) => {
      const top = Object.entries(stats[p.name].byCategory).sort((a, b) => b[1] - a[1])[0];
      stats[p.name].topCategory = top?.[0] || null;
    });
    return stats;
  }, [allDistStats]);

  const provStats = useMemo(() => {
    if (catFilter === 'all') return allProvStats;
    const stats = {};
    PROVINCES.forEach((p) => {
      const filteredArts = (allProvStats[p.name]?.articles || []).filter((a) => a.category === catFilter);
      const count = filteredArts.length;
      stats[p.name] = {
        total: count,
        byCategory: count > 0 ? { [catFilter]: count } : {},
        topCategory: count > 0 ? catFilter : null,
        articles: filteredArts,
      };
    });
    return stats;
  }, [allProvStats, catFilter]);

  const maxProv = Math.max(...Object.values(provStats).map((s) => s.total), 1);

  const mappedTotal = useMemo(
    () => Object.values(distStats).reduce((sum, s) => sum + s.total, 0),
    [distStats]
  );
  const activeDistrictCount = useMemo(
    () => Object.values(distStats).filter((s) => s.total > 0).length,
    [distStats]
  );
  const topDistrictEntry = useMemo(
    () => Object.entries(distStats).sort((a, b) => b[1].total - a[1].total)[0] || null,
    [distStats]
  );

  // Use normalized district & province pools so sidebar counts always match the map exactly.
  const selectedFullStats = selected?.type === 'district'
    ? allDistStats[selected.name]
    : selected?.type === 'province'
      ? allProvStats[selected.name]
      : null;

  const selectedArticles = useMemo(() => {
    if (!selected || !selectedFullStats) return [];
    const pool = selectedFullStats.articles || [];
    return pool
      .filter((a) => catFilter === 'all' || a.category === catFilter)
      .slice(0, 30)
      .map((a) => localizeArticle(a));
  }, [selected, selectedFullStats, catFilter, localizeArticle]);

  // Initialise Leaflet whenever switching into 'leaflet' mode, language, or theme changes.
  useEffect(() => {
    if (svgMode !== 'leaflet' || !mapRef.current) return undefined;

    const map = L.map(mapRef.current, {
      center: [28.39, 84.12],
      zoom: 7,
      minZoom: 5,
      maxZoom: 16,
      zoomControl: false,
      scrollWheelZoom: true,
      attributionControl: true,
    });
    leafRef.current = map;

    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'topright' }).addTo(map);

    const tileUrl = isNe || isDarkTheme ? NOLABEL_TILE_URL : TOPO_TILE_URL;
    tileRef.current = L.tileLayer(tileUrl, {
      maxZoom: 18,
      attribution: '© Esri',
    }).addTo(map);

    const fitNepal = () => {
      map.invalidateSize({ animate: false });
      map.fitBounds(NEPAL_BOUNDS, { padding: [18, 18], animate: false });
    };

    const resizeTimer = setTimeout(fitNepal, 60);
    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(mapRef.current);
    }

    return () => {
      clearTimeout(resizeTimer);
      ro?.disconnect();
      map.remove();
      leafRef.current = null;
      tileRef.current = null;
    };
  }, [svgMode, isNe, isDarkTheme]);

  // Render Leaflet district markers whenever stats/mode/filter/lang change.
  useEffect(() => {
    if (svgMode !== 'leaflet' || !leafRef.current) return;

    leafRef.current.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker || layer instanceof L.Marker) {
        leafRef.current.removeLayer(layer);
      }
    });

    Object.entries(DIST_COORDS).forEach(([dist, [lat, lng]]) => {
      const s = distStats[dist];
      if (!s || s.total === 0) return;
      const count = s.total;
      const prov = DIST_PROVINCE[dist] || 'Bagmati';
      const provColor = PROV_COLOR[prov] || '#94a3b8';
      const catColor = s.topCategory ? (CAT_COLORS[s.topCategory] || provColor) : provColor;
      const color = viewMode === 'dominant' ? catColor : provColor;
      const ratio = count / Math.max(maxDist, 1);
      const isCompactMap = (mapRef.current?.clientWidth || 800) < 480;
      const radius = isCompactMap ? (5 + ratio * 11) : (7 + ratio * 17);

      const circle = L.circleMarker([lat, lng], {
        radius,
        fillColor: color,
        color: '#ffffff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.84,
      }).addTo(leafRef.current);

      const dispDist = localizeDistrict(dist, effectiveLang);
      const dispProv = localizeProvince(prov, effectiveLang);
      const dispCount = formatNumber(count);
      const dispTopCat = s.topCategory ? localizeCategory(s.topCategory, effectiveLang) : '';

      circle.bindTooltip(
        `<div style="font-family:var(--font);min-width:128px;line-height:1.35">
          <b style="color:${color}">${dispDist}</b>
          <span style="color:var(--text-4);font-size:11px"> · ${dispProv}</span><br>
          <span style="font-size:16px;font-weight:900;color:var(--text-1)">${dispCount}</span>
          <span style="font-size:10px;color:var(--text-3)"> ${formatIncidentWord(count, isNe)}</span>
          ${s.topCategory ? `<br><span style="font-size:10px;font-weight:700;color:${CAT_COLORS[s.topCategory]}">${CAT_ICONS[s.topCategory]} ${dispTopCat}</span>` : ''}
        </div>`,
        { sticky: true, className: 'ncig-tip', direction: 'top', offset: [0, -radius] }
      );

      circle.on('click', () => {
        setSelected({ type: 'district', name: dist, color: provColor, prov });
      });

      if (count >= 2) {
        L.marker([lat, lng], {
          icon: L.divIcon({
            html: `<div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-family:var(--font);font-size:10px;font-weight:900;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,0.75);pointer-events:none">${dispCount}</div>`,
            className: '',
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          }),
          interactive: false,
          zIndexOffset: 500,
        }).addTo(leafRef.current);
      }
    });
  }, [distStats, maxDist, svgMode, viewMode, effectiveLang, isNe, formatNumber]);

  const cats = ['all', ...Object.keys(CAT_ICONS).filter((c) => c !== 'all')];

  const withAlpha = (hex, alpha) => {
    if (!hex || !hex.startsWith('#')) return hex;
    const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
    return `${hex}${a}`;
  };

  const provShortBadge = (p) => (
    isNe ? (PROV_CODE_NE[p.code] || localizeProvince(p.name, 'ne', { short: true })) : p.name.replace('Province No. ', 'P')
  );

  // Theme-aware SVG palette
  const svgPalette = isDarkTheme
    ? {
      bg: '#0f172a',
      grid: 'rgba(148,163,184,0.06)',
      mtn: 'rgba(148,163,184,0.08)',
      terai: 'rgba(16,185,129,0.07)',
      rangeText: 'rgba(203,213,225,0.42)',
      teraiText: 'rgba(52,211,153,0.48)',
      watermark: 'rgba(255,255,255,0.07)',
      emptyFill: 'rgba(148,163,184,0.08)',
      emptyStroke: 'rgba(148,163,184,0.28)',
      labelFill: '#f8fafc',
      labelHalo: 'rgba(15,23,42,0.9)',
      subLabelFill: '#e2e8f0',
    }
    : {
      bg: '#f1f5f9',
      grid: 'rgba(0,56,147,0.045)',
      mtn: 'rgba(148,163,184,0.20)',
      terai: 'rgba(16,185,129,0.09)',
      rangeText: 'rgba(30,58,138,0.42)',
      teraiText: 'rgba(5,122,85,0.52)',
      watermark: 'rgba(15,23,42,0.08)',
      emptyFill: 'rgba(255,255,255,0.72)',
      emptyStroke: 'rgba(100,116,139,0.32)',
      labelFill: '#0f172a',
      labelHalo: 'rgba(255,255,255,0.95)',
      subLabelFill: '#334155',
    };

  const hoveredInfo = useMemo(() => {
    if (!hovered) return null;
    if (svgMode === 'province') {
      const s = provStats[hovered] || { total: 0, topCategory: null };
      return {
        label: localizeProvince(hovered, effectiveLang),
        count: s.total,
        color: PROV_COLOR[hovered] || 'var(--royal)',
        topCategory: s.topCategory,
      };
    }
    const s = distStats[hovered] || { total: 0, topCategory: null };
    const prov = DIST_PROVINCE[hovered] || '';
    return {
      label: localizeDistrict(hovered, effectiveLang),
      sub: localizeProvince(prov, effectiveLang, { short: true }),
      count: s.total,
      color: PROV_COLOR[prov] || 'var(--royal)',
      topCategory: s.topCategory,
    };
  }, [hovered, svgMode, provStats, distStats, effectiveLang]);

  return (
    <div className="page">
      <div className="page-title">🗺️ {t('nav.map')}</div>
      <p style={{ fontSize: '0.74rem', color: 'var(--text-4)', marginTop: -6, marginBottom: 12 }}>
        {isNe
          ? <>📍 लेखको विषयवस्तुबाट पहिचान गरिएका स्थान · <b>{formatNumber(mappedTotal)}</b> पहिचान गरिएका घटना · <b>{formatNumber(activeDistrictCount)}</b> सक्रिय जिल्ला</>
          : <>📍 Incident locations extracted from article content · <b>{formatNumber(mappedTotal)}</b> mapped {formatIncidentWord(mappedTotal, false)} · <b>{formatNumber(activeDistrictCount)}</b> active districts</>}
      </p>

      <div className="map-controls-bar">
        <div className="map-seg-group" role="tablist" aria-label={isNe ? 'नक्सा प्रकार' : 'Map mode'}>
          {[
            { id: 'province', full: isNe ? '🗺️ प्रदेश नक्सा' : '🗺️ Province Map', short: isNe ? 'प्रदेश' : 'Provinces' },
            { id: 'district', full: isNe ? '🏘️ जिल्ला नक्सा' : '🏘️ District Map', short: isNe ? 'जिल्ला' : 'Districts' },
            { id: 'leaflet', full: isNe ? '📡 प्रत्यक्ष नक्सा' : '📡 Live Tiles', short: isNe ? 'प्रत्यक्ष' : 'Live' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={svgMode === m.id}
              className={`map-seg-btn${svgMode === m.id ? ' active-mode' : ''}`}
              onClick={() => { setSvgMode(m.id); setHovered(null); }}
            >
              <span className="map-mode-full">{m.full}</span>
              <span className="map-mode-short">{m.short}</span>
            </button>
          ))}
        </div>

        <div className="map-seg-group" role="group" aria-label={isNe ? 'रङ आधार' : 'Color scale'}>
          {['volume', 'dominant'].map((m) => (
            <button
              key={m}
              type="button"
              className={`map-seg-btn${viewMode === m ? ' active-view' : ''}`}
              onClick={() => setViewMode(m)}
            >
              {m === 'volume' ? (isNe ? '🔥 घनत्व' : '🔥 Heatmap') : (isNe ? '👑 प्रमुख विषय' : '👑 Dominant')}
            </button>
          ))}
        </div>
      </div>

      <div className="map-layout">
        <div className="map-panel">
          {(svgMode === 'province' || svgMode === 'district') ? (
            <div className="map-svg-box" style={{ background: svgPalette.bg }}>
              {hoveredInfo && (
                <div className="map-hover-chip">
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: hoveredInfo.color, flexShrink: 0 }} />
                  <b style={{ color: 'var(--text-1)' }}>{hoveredInfo.label}</b>
                  {hoveredInfo.sub && <span style={{ color: 'var(--text-4)' }}>{hoveredInfo.sub}</span>}
                  <span style={{ color: hoveredInfo.color, fontWeight: 800 }}>
                    {formatNumber(hoveredInfo.count)} {formatIncidentWord(hoveredInfo.count, isNe)}
                  </span>
                </div>
              )}

              <svg
                viewBox={NEPAL_MAP_VIEWBOX}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={isNe ? 'नेपालको अन्तरक्रियात्मक नक्सा' : 'Interactive map of Nepal'}
                style={{ background: svgPalette.bg }}
              >
                <defs>
                  <filter id="provglow">
                    <feGaussianBlur stdDeviation="2.5" result="b" />
                    <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                  <pattern id="ncig-map-grid" width="30" height="30" patternUnits="userSpaceOnUse">
                    <path d="M30 0L0 0 0 30" fill="none" stroke={svgPalette.grid} strokeWidth="0.6" />
                  </pattern>
                </defs>

                <rect width="820" height="320" fill="url(#ncig-map-grid)" />
                <path
                  d="M0,46L60,33L120,40L200,26L280,36L360,22L440,30L520,21L600,28L680,19L760,27L820,23L820,0L0,0Z"
                  fill={svgPalette.mtn}
                />
                <text
                  x="410"
                  y="14"
                  textAnchor="middle"
                  fill={svgPalette.rangeText}
                  fontSize="6.5"
                  fontFamily="var(--font)"
                  fontWeight="700"
                  letterSpacing={isNe ? '1' : '3'}
                >
                  {isNe ? '❄ हिमालय पर्वत शृङ्खला ❄' : '❄ HIMALAYAN RANGE ❄'}
                </text>
                <path d="M0,294L820,294L820,320L0,320Z" fill={svgPalette.terai} />
                <text
                  x="410"
                  y="309"
                  textAnchor="middle"
                  fill={svgPalette.teraiText}
                  fontSize="6.5"
                  fontFamily="var(--font)"
                  fontWeight="700"
                  letterSpacing={isNe ? '1' : '2.5'}
                >
                  {isNe ? 'तराई मैदान · नेपाल' : 'TERAI PLAINS · NEPAL'}
                </text>

                {PROVINCES.map((prov) => {
                  const pathD = NEPAL_PROVINCE_PATHS[prov.name];
                  if (svgMode === 'district') {
                    return (
                      <path
                        key={prov.code}
                        d={pathD}
                        fill="none"
                        stroke={prov.color}
                        strokeWidth="1.25"
                        strokeDasharray="3.5 2.5"
                        opacity="0.45"
                        style={{ pointerEvents: 'none' }}
                      />
                    );
                  }
                  const s = provStats[prov.name] || { total: 0, topCategory: null };
                  const ratio = s.total / Math.max(maxProv, 1);
                  const isSel = selected?.name === prov.name && selected?.type === 'province';
                  const isHov = hovered === prov.name;
                  const c = NEPAL_PROVINCE_CENTROIDS[prov.name];
                  const domColor = CAT_COLORS[s.topCategory] || prov.color;

                  const baseFill = s.total === 0
                    ? svgPalette.emptyFill
                    : viewMode === 'dominant'
                      ? withAlpha(domColor, 0.34 + ratio * 0.56)
                      : withAlpha(prov.color, 0.34 + ratio * 0.56);

                  const fillColor = isSel ? withAlpha(prov.color, 0.92) : isHov ? withAlpha(prov.color, 0.78) : baseFill;
                  const strokeColor = isSel || isHov ? '#ffffff' : withAlpha(prov.color, isDarkTheme ? 0.75 : 0.85);

                  return (
                    <g
                      key={prov.code}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelected((prev) => (prev?.name === prov.name && prev.type === 'province' ? null : { type: 'province', name: prov.name, color: prov.color }))}
                      onMouseEnter={() => setHovered(prov.name)}
                      onMouseLeave={() => setHovered(null)}
                    >
                      <path
                        d={pathD}
                        fill={fillColor}
                        stroke={strokeColor}
                        strokeWidth={isSel ? 2.4 : isHov ? 1.8 : 1.1}
                        filter={isSel ? 'url(#provglow)' : undefined}
                        style={{ transition: 'fill 0.18s ease, stroke-width 0.18s ease' }}
                      />

                      {c && (
                        <g style={{ pointerEvents: 'none' }}>
                          <text
                            x={c.x}
                            y={c.y - 4}
                            textAnchor="middle"
                            fill={svgPalette.labelFill}
                            stroke={svgPalette.labelHalo}
                            strokeWidth="2.8"
                            paintOrder="stroke"
                            fontSize={isSel ? 9 : 8}
                            fontFamily="var(--font)"
                            fontWeight="800"
                          >
                            {provShortBadge(prov)}
                          </text>
                          <text
                            x={c.x}
                            y={c.y + 8}
                            textAnchor="middle"
                            fill={svgPalette.subLabelFill}
                            stroke={svgPalette.labelHalo}
                            strokeWidth="2.4"
                            paintOrder="stroke"
                            fontSize="7.4"
                            fontFamily="var(--font)"
                            fontWeight="800"
                          >
                            {formatNumber(s.total)} {formatIncidentWord(s.total, isNe)}
                          </text>
                          {viewMode === 'dominant' && s.topCategory && (
                            <text
                              x={c.x}
                              y={c.y + 18}
                              textAnchor="middle"
                              fill={svgPalette.labelFill}
                              stroke={svgPalette.labelHalo}
                              strokeWidth="2"
                              paintOrder="stroke"
                              fontSize="6"
                              fontFamily="var(--font)"
                              fontWeight="700"
                            >
                              {localizeCategory(s.topCategory, effectiveLang)}
                            </text>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}

                {svgMode === 'district' && Object.entries(NEPAL_DISTRICT_PATHS).map(([dist, pathD]) => {
                  const s = distStats[dist] || { total: 0, topCategory: null };
                  const prov = DIST_PROVINCE[dist] || 'Bagmati';
                  const pColor = PROV_COLOR[prov] || '#64748b';
                  const ratio = s.total / Math.max(maxDist, 1);
                  const isSel = selected?.name === dist && selected?.type === 'district';
                  const isHov = hovered === dist;
                  const domColor = CAT_COLORS[s.topCategory] || pColor;
                  const centroid = NEPAL_DISTRICT_CENTROIDS[dist] || { x: 410, y: 160 };

                  const alpha = viewMode === 'dominant'
                    ? 0.30 + ratio * 0.62
                    : 0.28 + ratio * 0.66;

                  const fillCol = s.total === 0
                    ? svgPalette.emptyFill
                    : viewMode === 'dominant'
                      ? withAlpha(domColor, alpha)
                      : withAlpha(pColor, alpha);

                  const fill = isSel ? withAlpha(pColor, 0.94) : isHov ? withAlpha(pColor, 0.78) : fillCol;
                  const stroke = isSel || isHov
                    ? '#ffffff'
                    : s.total > 0
                      ? withAlpha(pColor, isDarkTheme ? 0.78 : 0.85)
                      : svgPalette.emptyStroke;
                  const sw = isSel ? 1.8 : isHov ? 1.2 : 0.55;
                  const dispDist = localizeDistrict(dist, effectiveLang);
                  const cx = Math.min(Math.max(centroid.x, 38), 782);
                  const cy = Math.min(Math.max(centroid.y, 18), 298);

                  return (
                    <g
                      key={dist}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setSelected((prev) => (prev?.name === dist && prev.type === 'district' ? null
                          : { type: 'district', name: dist, color: pColor, prov }));
                      }}
                      onMouseEnter={() => setHovered(dist)}
                      onMouseLeave={() => setHovered(null)}
                    >
                      <path
                        d={pathD}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={sw}
                        filter={isSel ? 'url(#provglow)' : undefined}
                        style={{ transition: 'fill 0.16s ease, stroke-width 0.16s ease' }}
                      />
                      {(isSel || isHov) && (
                        <g style={{ pointerEvents: 'none' }}>
                          <text
                            x={cx}
                            y={cy - 2}
                            textAnchor="middle"
                            fill={svgPalette.labelFill}
                            stroke={svgPalette.labelHalo}
                            strokeWidth="2.8"
                            paintOrder="stroke"
                            fontSize="7"
                            fontFamily="var(--font)"
                            fontWeight="800"
                          >
                            {dispDist.length > 13 ? `${dispDist.slice(0, 12)}…` : dispDist}
                          </text>
                          <text
                            x={cx}
                            y={cy + 7}
                            textAnchor="middle"
                            fill={pColor}
                            stroke={svgPalette.labelHalo}
                            strokeWidth="2.2"
                            paintOrder="stroke"
                            fontSize="6.2"
                            fontFamily="var(--font)"
                            fontWeight="800"
                          >
                            {formatNumber(s.total)}
                          </text>
                        </g>
                      )}
                      {s.total >= 2 && !isHov && !isSel && (
                        <text
                          x={centroid.x}
                          y={centroid.y + 2}
                          textAnchor="middle"
                          fill="#ffffff"
                          stroke="rgba(15,23,42,0.75)"
                          strokeWidth="1.8"
                          paintOrder="stroke"
                          fontSize="5.8"
                          fontFamily="var(--font)"
                          fontWeight="900"
                          style={{ pointerEvents: 'none' }}
                        >
                          {formatNumber(s.total)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            <div className="map-leaflet-box">
              <div ref={mapRef} style={{ width: '100%', height: '100%' }} />
            </div>
          )}

          {/* Province Legend Bar — in normal flow below the map so it never covers Nepal */}
          <div className="map-legend-bar">
            {PROVINCES.map((p) => {
              const isDim = selected && selected.name !== p.name && selected.prov !== p.name;
              return (
                <button
                  key={p.code}
                  type="button"
                  className="map-legend-item"
                  onClick={() => setSelected((s) => (s?.name === p.name && s.type === 'province' ? null : { type: 'province', name: p.name, color: p.color }))}
                  style={{ opacity: isDim ? 0.42 : 1 }}
                >
                  <span style={{ width: 9, height: 9, borderRadius: svgMode === 'leaflet' ? '50%' : 2, background: p.color, flexShrink: 0 }} />
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-2)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {provShortBadge(p)} <b style={{ color: p.color }}>({formatNumber(provStats[p.name]?.total || 0)})</b>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Global Category Filter Strip — works across Province, District & Live Tiles */}
          <div className="map-cat-strip" role="group" aria-label={isNe ? 'वर्ग छान्नुहोस्' : 'Filter by category'}>
            {cats.map((c) => (
              <button
                key={c}
                type="button"
                className={`map-cat-chip${catFilter === c ? ' active' : ''}`}
                style={catFilter === c && c !== 'all' ? { background: CAT_COLORS[c], borderColor: CAT_COLORS[c] } : undefined}
                onClick={() => setCatFilter(c)}
              >
                {c === 'all' ? (isNe ? 'सबै वर्ग' : 'All') : `${CAT_ICONS[c] || ''} ${localizeCategory(c, effectiveLang)}`}
              </button>
            ))}
          </div>

          {/* Compact summary strip balancing the map panel */}
          <div className="map-mini-stats">
            <div className="map-mini-stat">
              <div className="map-mini-stat-label">{isNe ? 'सक्रिय जिल्ला' : 'Active Districts'}</div>
              <div className="map-mini-stat-val">
                {formatNumber(activeDistrictCount)} / {formatNumber(77)}
              </div>
            </div>
            <div className="map-mini-stat">
              <div className="map-mini-stat-label">{isNe ? 'नक्सामा घटना' : 'Mapped Reports'}</div>
              <div className="map-mini-stat-val">{formatNumber(mappedTotal)}</div>
            </div>
            <div className="map-mini-stat">
              <div className="map-mini-stat-label">{isNe ? 'शीर्ष जिल्ला' : 'Top District'}</div>
              <div className="map-mini-stat-val">
                {topDistrictEntry && topDistrictEntry[1].total > 0
                  ? `${localizeDistrict(topDistrictEntry[0], effectiveLang)} (${formatNumber(topDistrictEntry[1].total)})`
                  : '—'}
              </div>
            </div>
          </div>
        </div>

        <div className="map-side">
          {selected ? (
            <>
              <div className="card" style={{ borderTop: `3px solid ${selected.color}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.98rem', color: selected.color }}>
                      {selected.type === 'district'
                        ? localizeDistrict(selected.name, effectiveLang)
                        : localizeProvince(selected.name, effectiveLang)}
                    </div>
                    <div style={{ fontSize: '0.69rem', color: 'var(--text-4)', marginTop: 2 }}>
                      {selected.type === 'district'
                        ? `${isNe ? 'जिल्ला' : 'District'} · ${localizeProvince(DIST_PROVINCE[selected.name] || '', effectiveLang)}`
                        : (isNe ? 'प्रदेश · नेपाल' : 'Province · Nepal')}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={isNe ? 'बन्द गर्नुहोस्' : 'Clear selection'}
                    onClick={() => setSelected(null)}
                    style={{ background: 'var(--bg-raised)', border: '1px solid var(--border)', borderRadius: 6, width: 26, height: 26, fontSize: '0.82rem', color: 'var(--text-2)', cursor: 'pointer', flexShrink: 0 }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ margin: '12px 0 8px', display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: '2.2rem', fontWeight: 900, color: 'var(--text-1)', lineHeight: 1 }}>
                    {formatNumber(catFilter === 'all' ? (selectedFullStats?.total || 0) : (selectedFullStats?.byCategory?.[catFilter] || 0))}
                  </span>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-4)' }}>
                    {formatIncidentWord(catFilter === 'all' ? (selectedFullStats?.total || 0) : (selectedFullStats?.byCategory?.[catFilter] || 0), isNe)}
                    {catFilter !== 'all' ? ` · ${localizeCategory(catFilter, effectiveLang)}` : ''}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 10 }}>
                  {Object.entries(selectedFullStats?.byCategory || {})
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([cat, n]) => (
                      <div key={cat} onClick={() => setCatFilter(catFilter === cat ? 'all' : cat)} style={{ cursor: 'pointer' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                          <span style={{ fontSize: '0.69rem', fontWeight: 700, color: CAT_COLORS[cat] }}>
                            {CAT_ICONS[cat]} {localizeCategory(cat, effectiveLang)}
                          </span>
                          <span style={{ fontSize: '0.69rem', fontWeight: 800, color: 'var(--text-1)' }}>{formatNumber(n)}</span>
                        </div>
                        <div style={{ height: 4, background: 'var(--bg-raised)', borderRadius: 2, overflow: 'hidden' }}>
                          <div style={{
                            width: `${(n / (selectedFullStats.total || 1)) * 100}%`,
                            height: '100%',
                            background: CAT_COLORS[cat],
                            borderRadius: 2,
                            transition: 'width 0.5s ease',
                          }} />
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div style={{ fontSize: '0.69rem', color: 'var(--text-4)' }}>
                📰 {formatNumber(selectedArticles.length)} {isNe ? 'लेख · वर्ग:' : 'articles · filter:'}{' '}
                <b style={{ color: 'var(--text-2)' }}>
                  {catFilter === 'all' ? (isNe ? 'सबै' : 'all') : localizeCategory(catFilter, effectiveLang)}
                </b>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {selectedArticles.length === 0
                  ? (
                    <div className="card" style={{ color: 'var(--text-4)', textAlign: 'center', padding: 20, fontSize: '0.8rem' }}>
                      {isNe ? 'मिल्दो लेख भेटिएन' : 'No matching articles'}
                    </div>
                  )
                  : selectedArticles.map((a, i) => {
                    const rawCat = a._rawCategory || a.category;
                    return (
                      <a
                        key={a.id || i}
                        href={a.link || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'block', padding: '10px 12px',
                          background: 'var(--bg-surface)', borderRadius: 9,
                          border: '1px solid var(--border)',
                          borderLeft: `3px solid ${CAT_COLORS[rawCat] || 'var(--royal)'}`,
                          textDecoration: 'none', transition: 'background 0.14s',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-raised)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--bg-surface)'; }}
                      >
                        <div style={{ fontSize: '0.66rem', color: CAT_COLORS[rawCat], fontWeight: 700, marginBottom: 3 }}>
                          {CAT_ICONS[rawCat]} {localizeCategory(rawCat, effectiveLang)}
                        </div>
                        <div style={{ fontSize: '0.79rem', fontWeight: 600, color: 'var(--text-1)', lineHeight: 1.4, marginBottom: 4 }}>
                          {a.title}
                        </div>
                        <div style={{ fontSize: '0.64rem', color: 'var(--text-4)' }}>
                          {a.source} · {a.timeAgo}
                        </div>
                      </a>
                    );
                  })}
              </div>
            </>
          ) : (
            <>
              <div className="card" style={{ background: 'linear-gradient(135deg,rgba(220,20,60,0.06),rgba(0,56,147,0.06))' }}>
                <div style={{ fontWeight: 700, marginBottom: 4, fontSize: '0.88rem', color: 'var(--text-1)' }}>
                  {isNe ? '👆 कुनै पनि प्रदेश वा जिल्ला छान्नुहोस्' : '👆 Click any province or district'}
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-3)', lineHeight: 1.6 }}>
                  {isNe
                    ? <>जिल्लाहरू <b>घटना संख्या</b> अनुसार रङ्गिएका छन् — स्थान समाचारको पाठबाट स्वतः निकालिएको हो।</>
                    : <>Areas are shaded by <b>incident count</b> extracted from article text, not the publisher&apos;s city.</>}
                </div>
              </div>

              <div style={{ fontWeight: 700, fontSize: '0.78rem', color: 'var(--text-2)', marginBottom: 2 }}>
                {isNe ? '🏆 प्रमुख जिल्लाहरू (घटना संख्या अनुसार)' : '🏆 Top Districts by Incidents'}
              </div>
              {Object.entries(distStats)
                .filter(([, s]) => s.total > 0)
                .sort((a, b) => b[1].total - a[1].total)
                .slice(0, 12)
                .map(([dist, s], i) => {
                  const prov = DIST_PROVINCE[dist] || '';
                  const color = PROV_COLOR[prov] || '#94a3b8';
                  const pct = Math.round((s.total / Math.max(maxDist, 1)) * 100);
                  const provBadge = isNe
                    ? localizeProvince(prov, 'ne', { short: true })
                    : prov.replace('Province No. ', 'P');
                  return (
                    <div
                      key={dist}
                      className="card"
                      style={{ padding: '9px 11px', cursor: 'pointer', borderTop: `2px solid ${color}` }}
                      onClick={() => setSelected({ type: 'district', name: dist, color, prov })}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                        <span style={{ fontSize: '0.64rem', fontWeight: 900, color: 'var(--text-4)', width: 18 }}>
                          #{formatNumber(i + 1)}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.8rem', color }}>
                            {localizeDistrict(dist, effectiveLang)}
                          </span>
                          <span style={{ fontSize: '0.62rem', color: 'var(--text-4)', marginLeft: 6 }}>{provBadge}</span>
                        </div>
                        <b style={{ fontSize: '0.9rem', color: 'var(--text-1)' }}>{formatNumber(s.total)}</b>
                      </div>
                      <div style={{ height: 4, background: 'var(--bg-raised)', borderRadius: 2, overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 2, transition: 'width 0.6s ease' }} />
                      </div>
                    </div>
                  );
                })}

              {activeDistrictCount === 0 && (
                <div className="card" style={{ textAlign: 'center', padding: 18, fontSize: '0.78rem', color: 'var(--text-4)' }}>
                  {isNe ? 'यस वर्गमा कुनै जिल्लाको घटना भेटिएन।' : 'No district incidents match this category filter.'}
                </div>
              )}

              <div style={{ fontWeight: 700, fontSize: '0.78rem', color: 'var(--text-2)', marginTop: 4, marginBottom: 2 }}>
                {isNe ? '📊 प्रादेशिक सारांश' : '📊 Province Summary'}
              </div>
              {PROVINCES.map((p) => {
                const s = provStats[p.name] || { total: 0 };
                const pct = Math.round((s.total / Math.max(maxProv, 1)) * 100);
                const capDisplay = isNe ? (PROVINCE_CAPITALS_NE[p.capital] || p.capital) : p.capital;
                return (
                  <div
                    key={p.code}
                    className="card"
                    style={{ padding: '10px 12px', cursor: 'pointer', borderTop: `2px solid ${p.color}` }}
                    onClick={() => setSelected({ type: 'province', name: p.name, color: p.color })}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.8rem', color: p.color }}>
                          {isNe ? p.ne : p.name}
                        </div>
                        <div style={{ fontSize: '0.62rem', color: 'var(--text-4)' }}>
                          {isNe ? `${provShortBadge(p)} · ${capDisplay}` : `${p.ne} · ${p.capital}`}
                        </div>
                      </div>
                      <b style={{ fontSize: '1.05rem', color: 'var(--text-1)' }}>{formatNumber(s.total)}</b>
                    </div>
                    <div style={{ height: 4, background: 'var(--bg-raised)', borderRadius: 2, overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: p.color, borderRadius: 2, transition: 'width 0.6s ease' }} />
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>

      <style>{`
        .ncig-tip {
          background: var(--bg-surface) !important;
          border: 1px solid var(--border) !important;
          border-radius: 8px !important;
          box-shadow: var(--shadow-md) !important;
          padding: 8px 11px !important;
          pointer-events: none !important;
          font-family: var(--font) !important;
        }
        .ncig-tip::before { display: none !important; }
        .map-leaflet-box .leaflet-control-zoom a {
          background: var(--bg-surface) !important;
          border: 1px solid var(--border) !important;
          color: var(--text-1) !important;
          font-weight: 700 !important;
        }
        .map-leaflet-box .leaflet-control-zoom a:hover {
          background: var(--bg-raised) !important;
        }
        .map-leaflet-box .leaflet-control-attribution {
          background: var(--bg-glass) !important;
          color: var(--text-4) !important;
          font-size: 9px !important;
          padding: 1px 6px !important;
          border-top-left-radius: 6px;
        }
      `}</style>
    </div>
  );
}
