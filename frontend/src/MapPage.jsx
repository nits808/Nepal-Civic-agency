/**
 * MapPage.jsx — Nepal Intelligence Map v4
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

const LIGHT_TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const NOLABEL_TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png';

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

  const distStats = useMemo(() => {
    const stats = {};
    Object.keys(DIST_PROVINCE).forEach((d) => {
      stats[d] = { total: 0, byCategory: {}, topCategory: null, articles: [] };
    });
    articles.forEach((a) => {
      const rawDist = a.district;
      const dist = rawDist === 'Janakpur' ? 'Dhanusha'
        : rawDist === 'Birgunj' ? 'Parsa'
        : rawDist === 'Biratnagar' ? 'Morang'
        : rawDist === 'Pokhara' ? 'Kaski'
        : rawDist === 'Hetauda' ? 'Makwanpur'
        : rawDist === 'Deukhuri' ? 'Dang'
        : rawDist === 'Birendranagar' ? 'Surkhet'
        : rawDist === 'Godawari' ? 'Kailali'
        : rawDist;
      if (!dist || !stats[dist]) return;
      stats[dist].total++;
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

  const maxDist = Math.max(...Object.values(distStats).map((s) => s.total), 1);

  const provStats = useMemo(() => {
    const stats = {};
    PROVINCES.forEach((p) => { stats[p.name] = { total: 0, byCategory: {}, topCategory: null }; });
    Object.entries(distStats).forEach(([d, s]) => {
      const prov = DIST_PROVINCE[d];
      if (!prov || !stats[prov]) return;
      stats[prov].total += s.total;
      Object.entries(s.byCategory).forEach(([cat, n]) => {
        stats[prov].byCategory[cat] = (stats[prov].byCategory[cat] || 0) + n;
      });
    });
    PROVINCES.forEach((p) => {
      const top = Object.entries(stats[p.name].byCategory).sort((a, b) => b[1] - a[1])[0];
      stats[p.name].topCategory = top?.[0] || null;
    });
    return stats;
  }, [distStats]);

  const maxProv = Math.max(...Object.values(provStats).map((s) => s.total), 1);

  const selectedArticles = useMemo(() => {
    if (!selected) return [];
    const pool = selected.type === 'district'
      ? distStats[selected.name]?.articles || []
      : articles.filter((a) => DIST_PROVINCE[a.district] === selected.name);
    return pool
      .filter((a) => catFilter === 'all' || a.category === catFilter)
      .slice(0, 25)
      .map((a) => localizeArticle(a));
  }, [selected, distStats, articles, catFilter, localizeArticle]);

  // Initialise Leaflet whenever switching into 'leaflet' mode or language changes
  useEffect(() => {
    if (svgMode !== 'leaflet' || !mapRef.current) return;

    const map = L.map(mapRef.current, {
      center: [28.39, 84.12],
      zoom: 7,
      zoomControl: false,
      scrollWheelZoom: true,
      attributionControl: false,
    });
    leafRef.current = map;

    L.control.zoom({ position: 'topright' }).addTo(map);

    tileRef.current = L.tileLayer(
      isNe ? NOLABEL_TILE_URL : LIGHT_TILE_URL,
      { maxZoom: 19, subdomains: 'abcd' }
    ).addTo(map);

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      leafRef.current = null;
      tileRef.current = null;
    };
  }, [svgMode, isNe]);

  // Add circle markers for districts whenever stats/mode/filter/lang change
  useEffect(() => {
    if (svgMode !== 'leaflet' || !leafRef.current) return;

    leafRef.current.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker || layer instanceof L.Marker) {
        leafRef.current.removeLayer(layer);
      }
    });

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

    Object.entries(DIST_COORDS).forEach(([dist, [lat, lng]]) => {
      const s = distStats[dist];
      if (!s || s.total === 0) return;
      const count = catFilter === 'all' ? s.total : (s.byCategory[catFilter] || 0);
      if (count === 0) return;
      const prov = DIST_PROVINCE[dist] || 'Unknown';
      const provColor = PROV_COLOR[prov] || '#94a3b8';
      const catColor = s.topCategory ? (CAT_COLORS[s.topCategory] || provColor) : provColor;
      const color = viewMode === 'dominant' ? catColor : provColor;
      const ratio = count / maxDist;
      const radius = 6 + ratio * 22;

      const circle = L.circleMarker([lat, lng], {
        radius,
        fillColor: color,
        color: '#fff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.78,
      }).addTo(leafRef.current);

      const dispDist = localizeDistrict(dist, effectiveLang);
      const dispProv = localizeProvince(prov, effectiveLang);
      const dispCount = formatNumber(count);
      const dispTopCat = s.topCategory ? localizeCategory(s.topCategory, effectiveLang) : '';

      circle.bindTooltip(
        `<div style="font-family:var(--font);min-width:120px">
          <b style="color:${color}">${dispDist}</b>
          <span style="color:#64748b;font-size:11px"> · ${dispProv}</span><br>
          <span style="font-size:16px;font-weight:900;color:#1e293b">${dispCount}</span>
          <span style="font-size:10px;color:#94a3b8"> ${isNe ? 'घटना' : 'incidents'}</span>
          ${s.topCategory ? `<br><span style="font-size:10px;font-weight:700;color:${CAT_COLORS[s.topCategory]}">${CAT_ICONS[s.topCategory]} ${dispTopCat}</span>` : ''}
        </div>`,
        { sticky: true, className: 'ncig-tip', direction: 'top', offset: [0, -radius] }
      );

      circle.on('click', () => {
        setSelected({ type: 'district', name: dist, color, prov });
      });

      if (count >= 3) {
        L.marker([lat, lng], {
          icon: L.divIcon({
            html: `<div style="font-family:var(--font);font-size:9px;font-weight:900;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,0.7);white-space:nowrap">${dispCount}</div>`,
            className: '',
            iconSize: [20, 12],
            iconAnchor: [10, 6],
          }),
          interactive: false,
          zIndexOffset: 500,
        }).addTo(leafRef.current);
      }
    });
  }, [distStats, maxDist, svgMode, catFilter, viewMode, effectiveLang, isNe, formatNumber]);

  const cats = ['all', ...Object.keys(CAT_ICONS).filter((c) => c !== 'all')];
  const selStats = selected?.type === 'district' ? distStats[selected.name] : provStats[selected?.name];

  const withAlpha = (hex, alpha) => {
    if (!hex || !hex.startsWith('#')) return hex;
    const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
    return `${hex}${a}`;
  };

  const provShortBadge = (p) => (isNe ? (PROV_CODE_NE[p.code] || localizeProvince(p.name, 'ne', { short: true })) : p.name.replace('Province No. ', 'P'));

  return (
    <div className="page">
      <div className="page-title">🗺️ {t('nav.map')}</div>
      <p style={{ fontSize: '0.72rem', color: 'var(--text-4)', marginTop: -8, marginBottom: 12 }}>
        {isNe
          ? <>📍 लेखको विषयवस्तुबाट पहिचान गरिएका स्थान · <b>{formatNumber(articles.length)}</b> लेख · <b>{formatNumber(Object.values(distStats).filter((s) => s.total > 0).length)}</b> सक्रिय जिल्ला</>
          : <>📍 Incident locations from article content · <b>{articles.length}</b> articles · <b>{Object.values(distStats).filter((s) => s.total > 0).length}</b> active districts</>}
      </p>

      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: 'var(--bg-raised)', padding: 3, borderRadius: 8, border: '1px solid var(--border)' }}>
          {[
            { id: 'province', label: isNe ? '🗺️ प्रदेश नक्सा' : '🗺️ Province Map' },
            { id: 'district', label: isNe ? '🏘️ जिल्ला नक्सा' : '🏘️ District Map' },
            { id: 'leaflet', label: isNe ? '📡 प्रत्यक्ष नक्सा' : '📡 Live Tiles' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => setSvgMode(m.id)}
              style={{
                fontSize: '0.7rem', padding: '5px 12px', border: 'none', cursor: 'pointer',
                borderRadius: 6, fontWeight: 700, fontFamily: 'var(--font)',
                background: svgMode === m.id ? 'var(--royal)' : 'transparent',
                color: svgMode === m.id ? '#fff' : 'var(--text-3)',
                transition: 'all 0.2s',
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 3, background: 'var(--bg-raised)', padding: 3, borderRadius: 8, border: '1px solid var(--border)' }}>
          {['volume', 'dominant'].map((m) => (
            <button
              key={m}
              onClick={() => setViewMode(m)}
              style={{
                fontSize: '0.7rem', padding: '5px 12px', border: 'none', cursor: 'pointer',
                borderRadius: 6, fontWeight: 700, fontFamily: 'var(--font)',
                background: viewMode === m ? 'var(--crimson)' : 'transparent',
                color: viewMode === m ? '#fff' : 'var(--text-3)',
                transition: 'all 0.2s',
              }}
            >
              {m === 'volume' ? (isNe ? '🔥 घनत्व नक्सा' : '🔥 Heatmap') : (isNe ? '👑 प्रमुख विषय' : '👑 Dominant')}
            </button>
          ))}
        </div>
      </div>

      <div className="map-layout">
        <div className="map-panel" style={{ display: 'flex', flexDirection: 'column' }}>
          {(svgMode === 'province' || svgMode === 'district') ? (
            <div className="map-svg-box" style={{ flex: 1, position: 'relative', minHeight: 420, overflow: 'hidden', background: 'var(--bg-raised)' }}>
              <svg
                width="100%"
                height="100%"
                viewBox={NEPAL_MAP_VIEWBOX}
                preserveAspectRatio="xMidYMid meet"
                style={{ display: 'block', background: 'var(--bg-raised)' }}
              >
                <defs>
                  <filter id="provglow">
                    <feGaussianBlur stdDeviation="3" result="b" />
                    <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                  <pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse">
                    <path d="M30 0L0 0 0 30" fill="none" stroke="rgba(0,56,147,0.04)" strokeWidth="0.5" />
                  </pattern>
                </defs>

                <rect width="820" height="320" fill="url(#grid)" />
                <path
                  d="M0,50L60,36L120,44L200,30L280,40L360,26L440,34L520,24L600,32L680,22L760,30L820,26L820,0L0,0Z"
                  fill="rgba(200,220,255,0.3)"
                />
                <text
                  x="410"
                  y="13"
                  textAnchor="middle"
                  fill="rgba(0,56,147,0.3)"
                  fontSize="6.5"
                  fontFamily="var(--font)"
                  fontWeight="700"
                  letterSpacing={isNe ? '1' : '3'}
                >
                  {isNe ? '❄ हिमालय पर्वत शृङ्खला ❄' : '❄ HIMALAYAN RANGE ❄'}
                </text>
                <path d="M0,290L820,290L820,320L0,320Z" fill="rgba(0,160,80,0.06)" />
                <text
                  x="410"
                  y="308"
                  textAnchor="middle"
                  fill="rgba(0,120,50,0.35)"
                  fontSize="6.5"
                  fontFamily="var(--font)"
                  letterSpacing={isNe ? '1' : '2'}
                >
                  {isNe ? 'तराई मैदान' : 'TERAI PLAINS'}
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
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                        opacity="0.45"
                      />
                    );
                  }
                  const s = provStats[prov.name] || { total: 0, topCategory: null };
                  const ratio = s.total / maxProv;
                  const isSel = selected?.name === prov.name;
                  const isHov = hovered === prov.name;
                  const c = NEPAL_PROVINCE_CENTROIDS[prov.name];
                  const domColor = CAT_COLORS[s.topCategory] || prov.color;

                  const baseFill = viewMode === 'dominant'
                    ? withAlpha(domColor, 0.20 + ratio * 0.70)
                    : withAlpha(prov.color, 0.35 + ratio * 0.55);

                  const fillColor = isSel ? `${prov.color}cc` : isHov ? `${prov.color}99` : baseFill;
                  const strokeColor = isSel || isHov ? prov.color : withAlpha(prov.color, 0.6);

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
                        strokeWidth={isSel ? 2.5 : isHov ? 1.8 : 1}
                        filter={isSel ? 'url(#provglow)' : undefined}
                        style={{ transition: 'all 0.2s' }}
                      />

                      {s.total > 5 && c && (
                        <circle cx={c.x} cy={c.y} r={8 + ratio * 14} fill={prov.color} opacity="0.12">
                          <animate attributeName="r" from={6} to={14 + ratio * 16} dur="2.5s" repeatCount="indefinite" />
                          <animate attributeName="opacity" from="0.18" to="0" dur="2.5s" repeatCount="indefinite" />
                        </circle>
                      )}

                      {c && (
                        <>
                          <circle
                            cx={c.x}
                            cy={c.y}
                            r={isSel || isHov ? 7 : 5}
                            fill={prov.color}
                            stroke="#fff"
                            strokeWidth="1.5"
                            filter="url(#provglow)"
                            style={{ transition: 'r 0.2s' }}
                          />
                          <text
                            x={c.x}
                            y={c.y - 10}
                            textAnchor="middle"
                            fill={isSel || isHov ? prov.color : '#1f2937'}
                            fontSize={isSel ? 8.5 : 7.5}
                            fontFamily="var(--font)"
                            fontWeight="800"
                            style={{ pointerEvents: 'none' }}
                          >
                            {provShortBadge(prov)}
                          </text>
                          <text
                            x={c.x}
                            y={c.y + 4}
                            textAnchor="middle"
                            fill={prov.color}
                            fontSize="6.5"
                            fontFamily="var(--font)"
                            fontWeight="700"
                            style={{ pointerEvents: 'none' }}
                          >
                            {formatNumber(s.total)} {isNe ? 'घटना' : 'incidents'}
                          </text>
                          {viewMode === 'dominant' && s.topCategory && (
                            <text
                              x={c.x}
                              y={c.y + 15}
                              textAnchor="middle"
                              fill={CAT_COLORS[s.topCategory] || '#475569'}
                              fontSize="6"
                              fontFamily="var(--font)"
                              fontWeight="700"
                              style={{ pointerEvents: 'none' }}
                            >
                              {localizeCategory(s.topCategory, effectiveLang)}
                            </text>
                          )}
                        </>
                      )}
                    </g>
                  );
                })}

                {svgMode === 'district' && Object.entries(NEPAL_DISTRICT_PATHS).map(([dist, pathD]) => {
                  const s = distStats[dist] || { total: 0, topCategory: null };
                  const prov = DIST_PROVINCE[dist] || 'Bagmati';
                  const pColor = PROV_COLOR[prov] || '#64748b';
                  const ratio = s.total / Math.max(maxDist, 1);
                  const isSel = selected?.name === dist;
                  const isHov = hovered === dist;
                  const domColor = CAT_COLORS[s.topCategory] || pColor;
                  const centroid = NEPAL_DISTRICT_CENTROIDS[dist] || { x: 410, y: 160 };

                  const alpha = s.total === 0 ? 0.08
                    : viewMode === 'dominant'
                      ? 0.28 + ratio * 0.62
                      : 0.20 + ratio * 0.70;

                  const fillCol = viewMode === 'dominant'
                    ? withAlpha(domColor, alpha)
                    : withAlpha(pColor, alpha);

                  const fill = isSel ? `${pColor}dd` : isHov ? `${pColor}bb` : fillCol;
                  const stroke = isSel || isHov ? pColor : s.total > 0 ? withAlpha(pColor, 0.7) : 'rgba(100,116,139,0.32)';
                  const sw = isSel ? 1.8 : isHov ? 1.3 : 0.55;
                  const dispDist = localizeDistrict(dist, effectiveLang);

                  return (
                    <g
                      key={dist}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setSelected((prev) => (prev?.name === dist && prev.type === 'district' ? null
                          : { type: 'district', name: dist, color: pColor, prov }));
                        setCatFilter('all');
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
                        style={{ transition: 'fill 0.2s, stroke-width 0.2s' }}
                      />
                      {(isSel || isHov) && (
                        <>
                          <text
                            x={centroid.x}
                            y={centroid.y - 2}
                            textAnchor="middle"
                            fill="#0f172a"
                            stroke="#fff"
                            strokeWidth="2.5"
                            paintOrder="stroke"
                            fontSize="6.5"
                            fontFamily="var(--font)"
                            fontWeight="800"
                            style={{ pointerEvents: 'none' }}
                          >
                            {dispDist.length > 12 ? `${dispDist.slice(0, 11)}…` : dispDist}
                          </text>
                          <text
                            x={centroid.x}
                            y={centroid.y + 6}
                            textAnchor="middle"
                            fill={pColor}
                            stroke="#fff"
                            strokeWidth="2"
                            paintOrder="stroke"
                            fontSize="5.5"
                            fontFamily="var(--font)"
                            fontWeight="700"
                            style={{ pointerEvents: 'none' }}
                          >
                            {formatNumber(s.total)}
                          </text>
                        </>
                      )}
                      {s.total >= 3 && !isHov && !isSel && (
                        <text
                          x={centroid.x}
                          y={centroid.y + 2}
                          textAnchor="middle"
                          fill="#fff"
                          stroke="rgba(15,23,42,0.55)"
                          strokeWidth="1.5"
                          paintOrder="stroke"
                          fontSize="5.5"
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

                <text
                  x="410"
                  y="317"
                  textAnchor="middle"
                  fill="rgba(0,0,0,0.12)"
                  fontSize="7"
                  fontFamily="var(--font)"
                  fontWeight="900"
                  letterSpacing={isNe ? '2' : '5'}
                >
                  {isNe ? 'नेपाल' : 'NEPAL'}
                </text>
              </svg>

              <div style={{
                position: 'absolute', bottom: 0, left: 0, right: 0,
                background: 'var(--bg-glass)', backdropFilter: 'blur(8px)',
                display: 'flex', flexWrap: 'wrap', gap: 8, padding: '7px 14px',
                borderTop: '1px solid rgba(0,0,0,0.06)',
              }}>
                {PROVINCES.map((p) => (
                  <div
                    key={p.code}
                    onClick={() => setSelected((s) => (s?.name === p.name && s.type === 'province' ? null : { type: 'province', name: p.name, color: p.color }))}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer',
                      opacity: selected && selected.name !== p.name ? 0.4 : 1, transition: 'opacity 0.2s',
                    }}
                  >
                    <div style={{ width: 9, height: 9, borderRadius: 2, background: p.color }} />
                    <span style={{ fontSize: '0.62rem', color: 'var(--text-3)', fontWeight: 700 }}>
                      {provShortBadge(p)} <b style={{ color: p.color }}>({formatNumber(provStats[p.name]?.total || 0)})</b>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ flex: 1, position: 'relative' }}>
              <div ref={mapRef} style={{ width: '100%', height: '480px' }} />

              <div style={{
                position: 'absolute', bottom: 44, left: 10, zIndex: 1200, maxWidth: '68%',
                background: 'var(--bg-glass)', backdropFilter: 'blur(10px)',
                padding: '7px 9px', borderRadius: 10,
                boxShadow: '0 4px 16px rgba(0,0,0,0.18)', border: '1px solid var(--border)',
                display: 'flex', gap: 4, flexWrap: 'wrap',
              }}>
                <div style={{
                  width: '100%', fontSize: '0.58rem', fontWeight: 800, color: 'var(--text-3)',
                  textTransform: 'uppercase', letterSpacing: 1, marginBottom: 1,
                }}>
                  {isNe ? 'वर्ग छान्नुहोस्' : 'Filter'}
                </div>
                {cats.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCatFilter(c)}
                    style={{
                      fontSize: '0.6rem', padding: '3px 7px', border: 'none', cursor: 'pointer',
                      borderRadius: 5, fontFamily: 'var(--font)', fontWeight: 600,
                      background: catFilter === c ? '#1e293b' : 'var(--bg-raised)',
                      color: catFilter === c ? '#fff' : 'var(--text-2)', transition: 'all 0.15s',
                    }}
                  >
                    {c === 'all' ? (isNe ? 'सबै' : 'All') : `${CAT_ICONS[c] || ''} ${localizeCategory(c, effectiveLang)}`}
                  </button>
                ))}
              </div>

              <div style={{
                position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 1100,
                background: 'var(--bg-glass)', backdropFilter: 'blur(6px)',
                display: 'flex', flexWrap: 'wrap', gap: 8, padding: '6px 12px',
                borderTop: '1px solid var(--border)',
              }}>
                {PROVINCES.map((p) => (
                  <div key={p.code} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <div style={{ width: 9, height: 9, borderRadius: '50%', background: p.color }} />
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-3)', fontWeight: 600 }}>
                      {provShortBadge(p)} ({formatNumber(provStats[p.name]?.total || 0)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="map-side">
          {selected ? (
            <>
              <div className="card" style={{ borderTop: `3px solid ${selected.color}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem', color: selected.color }}>
                      {selected.type === 'district'
                        ? localizeDistrict(selected.name, effectiveLang)
                        : localizeProvince(selected.name, effectiveLang)}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-4)', marginTop: 2 }}>
                      {selected.type === 'district'
                        ? `${isNe ? 'जिल्ला' : 'District'} · ${localizeProvince(DIST_PROVINCE[selected.name] || '', effectiveLang)}`
                        : (isNe ? 'प्रदेश · नेपाल' : 'Province · Nepal')}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelected(null)}
                    style={{ background: 'none', border: 'none', fontSize: '1rem', color: 'var(--text-4)', cursor: 'pointer' }}
                  >
                    ✕
                  </button>
                </div>

                <div style={{ margin: '12px 0 8px', display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: '2.4rem', fontWeight: 900, color: 'var(--text-1)', lineHeight: 1 }}>
                    {formatNumber(selStats?.total || 0)}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-4)' }}>{isNe ? 'घटनाहरू' : 'incidents'}</span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  {Object.entries(selStats?.byCategory || {})
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([cat, n]) => (
                      <div key={cat} onClick={() => setCatFilter(cat)} style={{ cursor: 'pointer' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                          <span style={{ fontSize: '0.67rem', fontWeight: 700, color: CAT_COLORS[cat] }}>
                            {CAT_ICONS[cat]} {localizeCategory(cat, effectiveLang)}
                          </span>
                          <span style={{ fontSize: '0.67rem', fontWeight: 800, color: 'var(--text-1)' }}>{formatNumber(n)}</span>
                        </div>
                        <div style={{ height: 3, background: 'var(--bg-raised)', borderRadius: 2 }}>
                          <div style={{
                            width: `${(n / (selStats.total || 1)) * 100}%`, height: '100%',
                            background: CAT_COLORS[cat], borderRadius: 2, transition: 'width 0.6s',
                          }} />
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {cats.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCatFilter(c)}
                    style={{
                      fontSize: '0.6rem', padding: '3px 7px', border: 'none', cursor: 'pointer',
                      borderRadius: 5, fontFamily: 'var(--font)', fontWeight: 600,
                      background: catFilter === c ? '#1e293b' : 'rgba(100,116,139,0.1)',
                      color: catFilter === c ? '#fff' : '#475569',
                    }}
                  >
                    {c === 'all' ? (isNe ? 'सबै' : 'All') : `${CAT_ICONS[c]} ${localizeCategory(c, effectiveLang)}`}
                  </button>
                ))}
              </div>

              <div style={{ fontSize: '0.67rem', color: 'var(--text-4)' }}>
                📰 {formatNumber(selectedArticles.length)} {isNe ? 'लेख · वर्ग:' : 'articles · filtered by:'}{' '}
                <b>{catFilter === 'all' ? (isNe ? 'सबै' : 'all') : localizeCategory(catFilter, effectiveLang)}</b>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {selectedArticles.length === 0
                  ? (
                    <div style={{ color: 'var(--text-4)', textAlign: 'center', padding: 20, fontSize: '0.8rem' }}>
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
                          display: 'block', padding: '9px 11px',
                          background: 'var(--bg-raised)', borderRadius: 8,
                          borderLeft: `3px solid ${CAT_COLORS[rawCat] || '#ccc'}`,
                          textDecoration: 'none', transition: 'background 0.15s',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--bg-raised)'; }}
                      >
                        <div style={{ fontSize: '0.65rem', color: CAT_COLORS[rawCat], fontWeight: 700, marginBottom: 2 }}>
                          {CAT_ICONS[rawCat]} {localizeCategory(rawCat, effectiveLang)}
                        </div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-1)', lineHeight: 1.4, marginBottom: 3 }}>
                          {a.title}
                        </div>
                        <div style={{ fontSize: '0.62rem', color: 'var(--text-4)' }}>
                          {a.source} · {a.timeAgo}
                        </div>
                      </a>
                    );
                  })}
              </div>
            </>
          ) : (
            <>
              <div className="card" style={{ background: 'linear-gradient(135deg,rgba(220,20,60,0.04),rgba(0,56,147,0.04))' }}>
                <div style={{ fontWeight: 700, marginBottom: 5, fontSize: '0.88rem' }}>
                  {isNe ? '👆 कुनै पनि प्रदेश वा जिल्ला छान्नुहोस्' : '👆 Click any province or district'}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-3)', lineHeight: 1.65 }}>
                  {isNe
                    ? <>जिल्लाहरू <b>घटना संख्या</b> अनुसार रङ्गिएका छन् — स्थान समाचारको पाठबाट स्वतः निकालिएको हो।</>
                    : <>Districts are coloured by <b>incident count</b> — location extracted from article text, not the source newspaper&apos;s city.</>}
                </div>
              </div>

              <div style={{ fontWeight: 700, fontSize: '0.78rem', color: 'var(--text-2)', marginBottom: 4 }}>
                {isNe ? '🏆 प्रमुख जिल्लाहरू (घटना संख्या अनुसार)' : '🏆 Top Districts by Incidents'}
              </div>
              {Object.entries(distStats)
                .filter(([, s]) => s.total > 0)
                .sort((a, b) => b[1].total - a[1].total)
                .slice(0, 15)
                .map(([dist, s], i) => {
                  const prov = DIST_PROVINCE[dist] || '';
                  const color = PROV_COLOR[prov] || '#94a3b8';
                  const pct = Math.round((s.total / maxDist) * 100);
                  const provBadge = isNe
                    ? localizeProvince(prov, 'ne', { short: true })
                    : prov.replace('Province No. ', 'P');
                  return (
                    <div
                      key={dist}
                      className="card"
                      style={{ padding: '9px 11px', cursor: 'pointer', borderTop: `2px solid ${color}` }}
                      onClick={() => { setSelected({ type: 'district', name: dist, color, prov }); setCatFilter('all'); }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <span style={{ fontSize: '0.62rem', fontWeight: 900, color: 'var(--text-4)', width: 16 }}>
                          #{formatNumber(i + 1)}
                        </span>
                        <div style={{ flex: 1 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.8rem', color }}>
                            {localizeDistrict(dist, effectiveLang)}
                          </span>
                          <span style={{ fontSize: '0.62rem', color: 'var(--text-4)', marginLeft: 6 }}>{provBadge}</span>
                        </div>
                        <b style={{ fontSize: '0.9rem', color: 'var(--text-1)' }}>{formatNumber(s.total)}</b>
                      </div>
                      <div style={{ height: 3, background: 'var(--bg-raised)', borderRadius: 2 }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 2, transition: 'width 1s' }} />
                      </div>
                    </div>
                  );
                })}

              <div style={{ fontWeight: 700, fontSize: '0.78rem', color: 'var(--text-2)', marginTop: 4, marginBottom: 4 }}>
                {isNe ? '📊 प्रादेशिक सारांश' : '📊 Province Summary'}
              </div>
              {PROVINCES.map((p) => {
                const s = provStats[p.name] || { total: 0 };
                const pct = Math.round((s.total / maxProv) * 100);
                const capDisplay = isNe ? (PROVINCE_CAPITALS_NE[p.capital] || p.capital) : p.capital;
                return (
                  <div
                    key={p.code}
                    className="card"
                    style={{ padding: '11px 13px', cursor: 'pointer', borderTop: `2px solid ${p.color}` }}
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
                      <b style={{ fontSize: '1.1rem', color: 'var(--text-1)' }}>{formatNumber(s.total)}</b>
                    </div>
                    <div style={{ height: 4, background: 'var(--bg-raised)', borderRadius: 2 }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: p.color, borderRadius: 2, transition: 'width 1s' }} />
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
          border: 1px solid rgba(0,0,0,0.08) !important;
          border-radius: 8px !important;
          box-shadow: 0 4px 20px rgba(0,0,0,0.14) !important;
          padding: 8px 11px !important;
          pointer-events: none !important;
          font-family: var(--font) !important;
        }
        .ncig-tip::before { display: none !important; }
        .leaflet-control-zoom a {
          background: var(--bg-glass) !important;
          border: 1px solid rgba(0,0,0,0.1) !important;
          color: #1e293b !important;
          font-weight: 700 !important;
        }
      `}</style>
    </div>
  );
}
