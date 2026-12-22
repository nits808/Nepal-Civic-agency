import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const provPath = path.join(__dirname, '..', 'public', 'nepal-provinces-simplified.geojson');
const distDataPath = path.join(__dirname, 'data', 'nepal-districts.json');
const distPublicPath = path.join(__dirname, '..', 'public', 'nepal-districts.json');
const srcPath = fs.existsSync(distDataPath) ? distDataPath : distPublicPath;

const provGj = JSON.parse(fs.readFileSync(provPath, 'utf8'));
const distGj = JSON.parse(fs.readFileSync(srcPath, 'utf8'));

// Map GeoJSON DIST_EN spelling to canonical DIST_MAP names in geography.js
const NAME_MAP = {
  Chitawan: 'Chitwan',
  Kabhrepalanchok: 'Kavrepalanchok',
  Kapilbastu: 'Kapilvastu',
  Makawanpur: 'Makwanpur',
  'Nawalparasi East': 'Nawalpur',
  'Nawalparasi West': 'Nawalparasi',
  Tanahu: 'Tanahun',
};

// Use EXACT same bounds + SVG box as genNepalPaths.mjs so districts align with provinces
function dataBounds(fc) {
  let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
  for (const f of fc.features) {
    const g = f.geometry;
    const multi = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of multi) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) {
          if (Number.isFinite(lon) && Number.isFinite(lat)) {
            if (lon < minLon) minLon = lon;
            if (lon > maxLon) maxLon = lon;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
          }
        }
      }
    }
  }
  const padLon = (maxLon - minLon) * 0.04 || 0.15;
  const padLat = (maxLat - minLat) * 0.06 || 0.15;
  return {
    minLon: minLon - padLon,
    maxLon: maxLon + padLon,
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
  };
}

function sqSegDist(p, a, b) {
  let x = a[0], y = a[1];
  let dx = b[0] - x, dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDP(pts, sqTol) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0, index = 0;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxDist) { index = i; maxDist = d; }
    }
    if (maxDist > sqTol) {
      keep[index] = 1;
      if (index - first > 1) stack.push([first, index]);
      if (last - index > 1) stack.push([index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

const bounds = dataBounds(provGj);
const svg = { x0: 8, y0: 8, x1: 812, y1: 312 };
const dLon = bounds.maxLon - bounds.minLon;
const dLat = bounds.maxLat - bounds.minLat;
const w = svg.x1 - svg.x0;
const h = svg.y1 - svg.y0;

const toXY = ([lon, lat]) => [
  Math.round((svg.x0 + ((lon - bounds.minLon) / dLon) * w) * 10) / 10,
  Math.round((svg.y0 + ((bounds.maxLat - lat) / dLat) * h) * 10) / 10,
];

// Simplify in SVG pixel space (~0.85 px tolerance gives crisp real borders at tiny size)
const SQ_TOL = 0.85 * 0.85;

const paths = {};
const centroids = {};

for (const f of distGj.features) {
  const rawName = f.properties?.DIST_EN;
  const name = NAME_MAP[rawName] || rawName;
  const g = f.geometry;
  const multi = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

  let dParts = [];
  let bestArea = -1;
  let bestCentroid = [410, 160];

  for (const poly of multi) {
    for (let rIdx = 0; rIdx < poly.length; rIdx++) {
      const projected = poly[rIdx].map(toXY);
      const simp = simplifyDP(projected, SQ_TOL);
      if (simp.length < 3) continue;
      const d = simp.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join('') + 'Z';
      dParts.push(d);

      // Compute polygon centroid/area for outer ring
      if (rIdx === 0) {
        let area = 0, cx = 0, cy = 0;
        for (let i = 0; i < simp.length - 1; i++) {
          const [x0, y0] = simp[i];
          const [x1, y1] = simp[i + 1];
          const a = x0 * y1 - x1 * y0;
          area += a;
          cx += (x0 + x1) * a;
          cy += (y0 + y1) * a;
        }
        const absArea = Math.abs(area);
        if (absArea > bestArea) {
          bestArea = absArea;
          if (absArea > 0.001) {
            bestCentroid = [Math.round((cx / (3 * area)) * 10) / 10, Math.round((cy / (3 * area)) * 10) / 10];
          }
        }
      }
    }
  }

  paths[name] = dParts.join('');
  centroids[name] = { x: bestCentroid[0], y: bestCentroid[1] };
}

const keys = Object.keys(paths).sort();
if (keys.length !== 77) {
  throw new Error(`Expected 77 districts, got ${keys.length}`);
}

const sortedPaths = Object.fromEntries(keys.map((k) => [k, paths[k]]));
const sortedCentroids = Object.fromEntries(keys.map((k) => [k, centroids[k]]));

const out = `// Auto-generated by frontend/scripts/genNepalDistrictPaths.mjs
// Real survey-grade Nepal district boundaries (all 77 districts), simplified via Douglas-Peucker.
// Projected identically to nepalMapPaths.js (viewBox 0 0 820 320, bounds from nepal-provinces-simplified.geojson).

export const NEPAL_DISTRICT_PATHS = ${JSON.stringify(sortedPaths, null, 2)};

export const NEPAL_DISTRICT_CENTROIDS = ${JSON.stringify(sortedCentroids, null, 2)};
`;

const outPath = path.join(__dirname, '..', 'src', 'nepalDistrictPaths.js');
fs.writeFileSync(outPath, out, 'utf8');
console.log(`Wrote ${outPath}: ${keys.length} districts, ${(out.length / 1024).toFixed(1)} kB`);
