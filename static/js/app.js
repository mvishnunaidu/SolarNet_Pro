/* ═══════════════════════════════════════════════════════════════
   SolarNet Pro v5 — app.js | Production-Ready with Full Fallbacks
   ═══════════════════════════════════════════════════════════════
   Fallback chain (client-side):
     1. Live backend API
     2. Client-side city database (instant offline data)
     3. Physics-based clear-sky synthetic solar model
   Errors: NEVER show raw HTTP codes — always show data or friendly message.
   ═══════════════════════════════════════════════════════════════ */
'use strict';

/* ── Globals ─────────────────────────────────────────────── */
let locChart             = null;
let mapInstance          = null;
let mapMarker            = null;
let currentMetrics       = null;
let chartRequestInFlight = false;
let autoRefreshInterval  = null;

window.liveTzName       = 'Asia/Kolkata';
window.lastForecastData = null;

/* ── Helpers ─────────────────────────────────────────────── */
const el  = id => document.getElementById(id);
const clr = id => { const e = el(id); if (e) { e.textContent = ''; e.style.display = 'none'; } };
const err = (id, msg) => {
  const e = el(id);
  if (!e) return;
  e.textContent = '⚠ ' + msg;
  e.style.display = 'block';
};

/* ── Status notice (non-blocking, auto-dismiss) ──────────── */
let noticeTimer = null;
function showStatusNotice(msg, type = 'warn') {
  let bar = el('status-notice-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'status-notice-bar';
    bar.style.cssText = `
      position:fixed; bottom:24px; left:50%; transform:translateX(-50%);
      background:#1E2D40; border:1px solid rgba(245,158,11,0.4);
      color:#CBD5E1; font-family:'Space Mono',monospace; font-size:0.75rem;
      padding:10px 20px; border-radius:10px; z-index:9999;
      box-shadow:0 4px 24px rgba(0,0,0,0.5); max-width:520px; text-align:center;
      transition:opacity 0.4s ease;
    `;
    document.body.appendChild(bar);
  }
  bar.textContent = msg;
  bar.style.borderColor = type === 'warn' ? 'rgba(245,158,11,0.5)' : (type === 'success' ? 'rgba(16,185,129,0.7)' : 'rgba(34,211,238,0.5)');
  bar.style.opacity = '1';
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { bar.style.opacity = '0'; }, 3000);
}

/* ── Safe JSON fetch with timeout ────────────────────────── */
async function fetchJ(url, opts = {}, ms = 22000) {
  const ctrl = new AbortController();
  const tid  = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = d?.error || d?.message || 'Service temporarily unavailable';
      throw new Error(msg);
    }
    return d;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Request timed out — using offline mode');
    throw e;
  } finally {
    clearTimeout(tid);
  }
}

/* ── Clock ───────────────────────────────────────────────── */
const pad  = n => String(n).padStart(2, '0');
const tick = () => {
  const n = new Date();
  const c = el('live-clock');
  if (c) {
    let h = n.getHours();
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    c.textContent = `${pad(h)}:${pad(n.getMinutes())}:${pad(n.getSeconds())} ${ampm}`;
  }
};
setInterval(tick, 1000); tick();

/* ── Radiation classification ────────────────────────────── */
function classifyRad(val) {
  if (val <  100) return { label:'Negligible', emoji:'🌑', color:'#64748B', bg:'rgba(100,116,139,0.12)', border:'rgba(100,116,139,0.3)' };
  if (val <  300) return { label:'Very Low',   emoji:'🌤', color:'#38BDF8', bg:'rgba(56,189,248,0.12)',  border:'rgba(56,189,248,0.35)' };
  if (val <  500) return { label:'Low',        emoji:'⛅', color:'#22D3EE', bg:'rgba(34,211,238,0.12)',  border:'rgba(34,211,238,0.35)' };
  if (val <  800) return { label:'Moderate',   emoji:'🌤️', color:'#F59E0B', bg:'rgba(245,158,11,0.12)',  border:'rgba(245,158,11,0.35)' };
  if (val < 1100) return { label:'High',       emoji:'☀️', color:'#FB923C', bg:'rgba(251,146,60,0.12)',  border:'rgba(251,146,60,0.35)' };
  return                  { label:'Very High',  emoji:'🔥', color:'#F87171', bg:'rgba(248,113,113,0.12)', border:'rgba(248,113,113,0.35)' };
}

/* ── Client-Side City Database ───────────────────────────── */
const CITY_DB = {
  'hyderabad':     { temperature:89, pressure:29.70, humidity:45, wind_dir:200, wind_speed:8,  lat:17.385, lon:78.487,  country:'IN', description:'Clear Sky' },
  'nellore':       { temperature:90, pressure:29.80, humidity:55, wind_dir:180, wind_speed:8,  lat:14.442, lon:79.987,  country:'IN', description:'Sunny' },
  'vijayawada':    { temperature:92, pressure:29.80, humidity:55, wind_dir:180, wind_speed:10, lat:16.506, lon:80.648,  country:'IN', description:'Partly Cloudy' },
  'visakhapatnam': { temperature:86, pressure:29.90, humidity:70, wind_dir:90,  wind_speed:12, lat:17.687, lon:83.218,  country:'IN', description:'Coastal Haze' },
  'vizag':         { temperature:86, pressure:29.90, humidity:70, wind_dir:90,  wind_speed:12, lat:17.687, lon:83.218,  country:'IN', description:'Coastal Haze' },
  'guntur':        { temperature:91, pressure:29.80, humidity:52, wind_dir:195, wind_speed:9,  lat:16.301, lon:80.443,  country:'IN', description:'Sunny' },
  'tirupati':      { temperature:88, pressure:29.60, humidity:60, wind_dir:220, wind_speed:7,  lat:13.629, lon:79.419,  country:'IN', description:'Clear Sky' },
  'kurnool':       { temperature:91, pressure:29.70, humidity:45, wind_dir:210, wind_speed:8,  lat:15.828, lon:78.037,  country:'IN', description:'Hot & Sunny' },
  'kadapa':        { temperature:90, pressure:29.75, humidity:48, wind_dir:200, wind_speed:7,  lat:14.467, lon:78.823,  country:'IN', description:'Clear' },
  'anantapur':     { temperature:92, pressure:29.65, humidity:42, wind_dir:215, wind_speed:9,  lat:14.683, lon:77.600,  country:'IN', description:'Dry & Sunny' },
  'rajahmundry':   { temperature:89, pressure:29.80, humidity:65, wind_dir:170, wind_speed:8,  lat:17.005, lon:81.780,  country:'IN', description:'Humid' },
  'ongole':        { temperature:89, pressure:29.82, humidity:58, wind_dir:185, wind_speed:8,  lat:15.503, lon:80.045,  country:'IN', description:'Partly Sunny' },
  'eluru':         { temperature:88, pressure:29.80, humidity:60, wind_dir:180, wind_speed:7,  lat:16.712, lon:81.095,  country:'IN', description:'Clear' },
  'chennai':       { temperature:93, pressure:29.80, humidity:68, wind_dir:90,  wind_speed:14, lat:13.083, lon:80.271,  country:'IN', description:'Humid & Sunny' },
  'madras':        { temperature:93, pressure:29.80, humidity:68, wind_dir:90,  wind_speed:14, lat:13.083, lon:80.271,  country:'IN', description:'Humid & Sunny' },
  'bangalore':     { temperature:80, pressure:29.50, humidity:50, wind_dir:250, wind_speed:9,  lat:12.972, lon:77.595,  country:'IN', description:'Partly Cloudy' },
  'bengaluru':     { temperature:80, pressure:29.50, humidity:50, wind_dir:250, wind_speed:9,  lat:12.972, lon:77.595,  country:'IN', description:'Partly Cloudy' },
  'mumbai':        { temperature:88, pressure:29.90, humidity:78, wind_dir:270, wind_speed:16, lat:19.076, lon:72.878,  country:'IN', description:'Hazy' },
  'bombay':        { temperature:88, pressure:29.90, humidity:78, wind_dir:270, wind_speed:16, lat:19.076, lon:72.878,  country:'IN', description:'Hazy' },
  'delhi':         { temperature:96, pressure:29.70, humidity:32, wind_dir:310, wind_speed:10, lat:28.614, lon:77.209,  country:'IN', description:'Clear & Hot' },
  'new delhi':     { temperature:96, pressure:29.70, humidity:32, wind_dir:310, wind_speed:10, lat:28.614, lon:77.209,  country:'IN', description:'Clear & Hot' },
  'kolkata':       { temperature:90, pressure:29.80, humidity:72, wind_dir:180, wind_speed:8,  lat:22.573, lon:88.364,  country:'IN', description:'Partly Cloudy' },
  'calcutta':      { temperature:90, pressure:29.80, humidity:72, wind_dir:180, wind_speed:8,  lat:22.573, lon:88.364,  country:'IN', description:'Partly Cloudy' },
  'pune':          { temperature:85, pressure:29.50, humidity:48, wind_dir:260, wind_speed:11, lat:18.520, lon:73.857,  country:'IN', description:'Clear Sky' },
  'ahmedabad':     { temperature:98, pressure:29.70, humidity:30, wind_dir:300, wind_speed:12, lat:23.023, lon:72.572,  country:'IN', description:'Hot & Clear' },
  'jaipur':        { temperature:100,pressure:29.60, humidity:25, wind_dir:290, wind_speed:10, lat:26.912, lon:75.787,  country:'IN', description:'Hot & Dry' },
  'surat':         { temperature:92, pressure:29.85, humidity:65, wind_dir:280, wind_speed:12, lat:21.195, lon:72.830,  country:'IN', description:'Humid' },
  'lucknow':       { temperature:94, pressure:29.70, humidity:40, wind_dir:300, wind_speed:9,  lat:26.847, lon:80.947,  country:'IN', description:'Hot' },
  'bhopal':        { temperature:92, pressure:29.65, humidity:45, wind_dir:290, wind_speed:8,  lat:23.259, lon:77.413,  country:'IN', description:'Partly Sunny' },
  'indore':        { temperature:93, pressure:29.60, humidity:42, wind_dir:295, wind_speed:9,  lat:22.719, lon:75.857,  country:'IN', description:'Clear & Hot' },
  'new york':      { temperature:70, pressure:29.90, humidity:55, wind_dir:250, wind_speed:12, lat:40.713, lon:-74.006, country:'US', description:'Clear' },
  'london':        { temperature:58, pressure:30.00, humidity:70, wind_dir:230, wind_speed:14, lat:51.508, lon:-0.128,  country:'GB', description:'Cloudy' },
  'tokyo':         { temperature:75, pressure:29.90, humidity:65, wind_dir:180, wind_speed:10, lat:35.683, lon:139.692, country:'JP', description:'Partly Cloudy' },
  'sydney':        { temperature:72, pressure:30.00, humidity:60, wind_dir:270, wind_speed:13, lat:-33.869,lon:151.209, country:'AU', description:'Clear Sky' },
  'dubai':         { temperature:105,pressure:29.80, humidity:40, wind_dir:310, wind_speed:12, lat:25.204, lon:55.270,  country:'AE', description:'Very Hot' },
  'singapore':     { temperature:86, pressure:29.90, humidity:80, wind_dir:180, wind_speed:8,  lat:1.352,  lon:103.820, country:'SG', description:'Tropical Haze' },
  'paris':         { temperature:62, pressure:29.95, humidity:72, wind_dir:240, wind_speed:11, lat:48.857, lon:2.351,   country:'FR', description:'Partly Cloudy' },
  'berlin':        { temperature:60, pressure:30.00, humidity:68, wind_dir:220, wind_speed:13, lat:52.520, lon:13.405,  country:'DE', description:'Cloudy' },
  'beijing':       { temperature:78, pressure:29.85, humidity:50, wind_dir:280, wind_speed:11, lat:39.906, lon:116.391, country:'CN', description:'Hazy' },
  'los angeles':   { temperature:75, pressure:29.95, humidity:62, wind_dir:260, wind_speed:10, lat:34.052, lon:-118.244,country:'US', description:'Sunny' },
  'toronto':       { temperature:65, pressure:29.90, humidity:60, wind_dir:240, wind_speed:13, lat:43.700, lon:-79.416, country:'CA', description:'Partly Cloudy' },
};

/* ── Physics-Based Clear-Sky Solar Model ─────────────────── */
// Monthly solar declination angles
const DECL_DEG = [-23, -17, -8, 4, 15, 22, 23, 18, 8, -3, -15, -22];

function clearSkySolar(lat, month, hour, cloudFactor = 0.80) {
  const m    = Math.max(1, Math.min(12, month));
  const decl = DECL_DEG[m - 1] * Math.PI / 180;
  const latR = lat * Math.PI / 180;
  const ha   = (hour - 12) * 15 * Math.PI / 180;
  const cosZ = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha);
  return Math.max(0, Math.round(1050 * cosZ * cloudFactor));
}

/* ── Generate 24-hour synthetic forecast (client-side) ───── */
function generateSyntheticForecast(lat, lon, month) {
  const now = new Date();
  const times = [], poa = [], ghi = [], rf = [], xgb = [];
  for (let i = 0; i < 24; i++) {
    const hr  = (now.getHours() + i) % 24;
    const fmt = hr === 0 ? '12:00 AM' : hr < 12 ? `${hr}:00 AM` : hr === 12 ? '12:00 PM' : `${hr - 12}:00 PM`;
    times.push(fmt);
    const g  = clearSkySolar(lat, month, hr);
    const p  = Math.round(g * 1.08); // ~8% gain from tilted panel
    ghi.push(g); poa.push(p);
    rf.push(Math.round(p * 0.97));
    xgb.push(Math.round(p * 1.03));
  }
  const peakIdx     = poa.indexOf(Math.max(...poa));
  const dailyPoa    = (poa.reduce((a, b) => a + b, 0) / 1000).toFixed(3);
  const productive  = poa.filter(v => v > 150).length;
  return {
    times, poa, ghi, rf, xgb, nasa: [],
    daily_poa_kwh:   dailyPoa,
    daily_ghi_kwh:   (ghi.reduce((a, b) => a + b, 0) / 1000).toFixed(3),
    peak_value:      Math.max(...poa),
    peak_hour:       peakIdx,
    productive_hours:productive,
    weather_source:  'synthetic-clearsky',
    estimated:       true,
  };
}

/* ── Find city in local DB (exact + partial match) ────────── */
function findCityLocal(cityInput) {
  const key = (cityInput || '').toLowerCase().trim();
  if (!key) return null;
  // Exact match
  if (CITY_DB[key]) return { ...CITY_DB[key], _key: key };
  // Partial match
  for (const [k, v] of Object.entries(CITY_DB)) {
    if (k.includes(key) || key.includes(k)) return { ...v, _key: k };
  }
  return null;
}

/* ── Leaflet Map (Street / Satellite / Dark + Town Search + GPS) ── */
let mapIcon         = null;
let mapBaseLayer    = null;
let mapLabelsLayer  = null;
let currentMapMode  = 'street';
let mapSuggestTimer = null;
let mapSuggestSeq   = 0;
let mapSuggestionsList = [];
let mapActiveIdx    = -1;
let pendingMapPlaceLabel = null;
let reverseGeoSeq   = 0;

function initMap() {
  if (typeof L === 'undefined') return;
  // Lock pan bounds cleanly to India (no repeating multi-world copies) and default zoom to Tirupati
  const indiaBounds = L.latLngBounds([5.5, 66.5], [38.0, 98.5]);
  mapInstance = L.map('location-map', {
    center: [13.6288, 79.4192],
    zoom: 11,
    minZoom: 4,
    maxZoom: 20,
    maxBounds: indiaBounds,
    maxBoundsViscosity: 0.9,
    worldCopyJump: false,
  });
  setMapLayer('street');

  mapIcon = L.divIcon({
    html: `<div style="position:relative;width:28px;height:28px;border-radius:50% 50% 50% 0;background:linear-gradient(135deg,#EA4335,#D93025);border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.45);transform:rotate(-45deg)"><div style="position:absolute;top:50%;left:50%;width:9px;height:9px;border-radius:50%;background:#FFFFFF;transform:translate(-50%,-50%)"></div></div>`,
    className: '', iconSize: [28, 28], iconAnchor: [14, 28]
  });

  mapInstance.on('click', e => {
    setMapLoc(e.latlng.lat, e.latlng.lng, true, true);
  });
  setTimeout(() => { try { mapInstance.invalidateSize(true); } catch (e) {} }, 350);
  window.addEventListener('resize', () => { try { mapInstance.invalidateSize(true); } catch (e) {} });
}

function setMapLayer(mode) {
  if (!mapInstance || typeof L === 'undefined') return;
  currentMapMode = mode;
  const mapEl = el('location-map');
  if (mapEl) mapEl.classList.toggle('map-mode-dark', mode === 'dark');

  if (mapBaseLayer) { mapInstance.removeLayer(mapBaseLayer); mapBaseLayer = null; }
  if (mapLabelsLayer) { mapInstance.removeLayer(mapLabelsLayer); mapLabelsLayer = null; }

  if (mode === 'satellite') {
    // Google Maps Hybrid Satellite (sharp rooftop imagery + clean street/town labels)
    mapBaseLayer = L.tileLayer(
      'https://mt{s}.google.com/vt/lyrs=y&hl=en&x={x}&y={y}&z={z}',
      { subdomains: ['0', '1', '2', '3'], maxZoom: 20, noWrap: true, attribution: '© Google' }
    ).addTo(mapInstance);
  } else if (mode === 'dark') {
    // Previous dark map theme: OpenStreetMap with .map-mode-dark invert filter
    mapBaseLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, noWrap: true, attribution: '© OSM' }
    ).addTo(mapInstance);
  } else {
    // Google Maps Standard Road Map theme
    mapBaseLayer = L.tileLayer(
      'https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}',
      { subdomains: ['0', '1', '2', '3'], maxZoom: 20, noWrap: true, attribution: '© Google' }
    ).addTo(mapInstance);
  }

  ['map-btn-street', 'map-btn-sat', 'map-btn-dark'].forEach(id => el(id)?.classList.remove('active'));
  if (mode === 'satellite') el('map-btn-sat')?.classList.add('active');
  else if (mode === 'dark') el('map-btn-dark')?.classList.add('active');
  else el('map-btn-street')?.classList.add('active');
}

function setMapLoc(lat, lng, popup = false, resolvePlace = true, zoomLevel = null, knownLabel = null) {
  lat = parseFloat(Number(lat).toFixed(4));
  lng = parseFloat(Number(lng).toFixed(4));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  if (!mapMarker && mapInstance && mapIcon) {
    mapMarker = L.marker([lat, lng], { icon: mapIcon, draggable: true }).addTo(mapInstance);
    mapMarker.on('dragend', e => {
      const p = e.target.getLatLng();
      setMapLoc(p.lat, p.lng, true, true);
    });
  } else if (mapMarker) {
    mapMarker.setLatLng([lat, lng]);
  }
  if (mapInstance) {
    if (zoomLevel) mapInstance.setView([lat, lng], zoomLevel, { animate: true });
    else mapInstance.panTo([lat, lng], { animate: false });
  }
  if (el('lat')) el('lat').value = lat;
  if (el('lon')) el('lon').value = lng;
  if (el('map-lat-input')) el('map-lat-input').value = lat;
  if (el('map-lon-input')) el('map-lon-input').value = lng;

  pendingMapPlaceLabel = knownLabel || null;
  const initialLabel = knownLabel || `Coordinates (${lat}°, ${lng}°)`;
  const txt = `<div style="min-width:190px;line-height:1.5"><strong>📍 ${escapeHtml(initialLabel)}</strong><br/><span style="font-size:0.75rem;color:#94A3B8">${lat}°, ${lng}°</span><br/><span style="color:#FBBF24;font-size:0.75rem">Click <strong>Predict &amp; View Full Report</strong> below</span></div>`;
  if (mapMarker) { mapMarker.bindPopup(txt); if (popup) mapMarker.openPopup(); }

  if (resolvePlace) {
    resolveMapPlaceOnly(lat, lng, knownLabel);
  }
}

async function resolveMapPlaceOnly(lat, lon, knownLabel = null) {
  const seq = ++reverseGeoSeq;
  let placeLabel = knownLabel || `Coordinates (${lat}°, ${lon}°)`;
  if (!knownLabel) {
    updateMapPopupAndReadout(placeLabel, lat, lon, null, null, null, false, true);
    try {
      const rev = await fetchJ(`/api/reverse-geocode?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, {}, 4500);
      if (seq === reverseGeoSeq && rev?.label) {
        placeLabel = rev.label;
      }
    } catch (e) { /* fallback to coords label */ }
  }
  if (seq !== reverseGeoSeq) return;
  pendingMapPlaceLabel = placeLabel;
  updateMapPopupAndReadout(placeLabel, lat, lon, null, null, null, true, true);
  showStatusNotice(`📍 Selected ${placeLabel} — click "Predict & View Full Report" to run prediction.`, 'info');
}

function updateMapPopupAndReadout(placeLabel, lat, lon, nowRad, dayKwh, peakRad, shouldOpenPopup = false, pendingOnly = false) {
  const readout = el('map-live-readout');
  if (readout) readout.classList.remove('hidden');
  if (el('map-place-name')) el('map-place-name').textContent = `${placeLabel} (${lat}°, ${lon}°)`;
  if (el('map-now-rad'))    el('map-now-rad').textContent    = nowRad != null ? Math.round(nowRad) : '—';
  if (el('map-day-kwh'))    el('map-day-kwh').textContent    = dayKwh != null ? Number(dayKwh).toFixed(2) : '—';
  if (el('map-peak-rad'))   el('map-peak-rad').textContent   = peakRad != null ? Math.round(peakRad) : '—';

  if (mapMarker) {
    const html = pendingOnly
      ? `<div style="min-width:190px;line-height:1.55">
           <div style="font-weight:700;color:#FBBF24;margin-bottom:4px">📍 ${escapeHtml(placeLabel)}</div>
           <div style="font-size:0.75rem;color:#94A3B8;margin-bottom:6px">${lat}°, ${lon}°</div>
           <div style="font-size:0.75rem;color:#CBD5E1">Click <strong>Predict &amp; View Full Report</strong> to predict solar radiation.</div>
         </div>`
      : `<div style="min-width:190px;line-height:1.55">
           <div style="font-weight:700;color:#FBBF24;margin-bottom:4px">📍 ${escapeHtml(placeLabel)}</div>
           <div style="font-size:0.75rem;color:#94A3B8;margin-bottom:6px">${lat}°, ${lon}°</div>
           <div>☀️ Now: <strong style="color:#FBBF24">${nowRad != null ? Math.round(nowRad) + ' W/m²' : '—'}</strong></div>
           <div>⚡ 24h POA: <strong style="color:#38BDF8">${dayKwh != null ? Number(dayKwh).toFixed(2) + ' kWh/m²' : '—'}</strong></div>
           <div>🌤️ Peak: <strong style="color:#34D399">${peakRad != null ? Math.round(peakRad) + ' W/m²' : '—'}</strong></div>
         </div>`;
    mapMarker.setPopupContent(html);
    if (shouldOpenPopup && !mapMarker.isPopupOpen()) mapMarker.openPopup();
  }
}

let coordsFetchDebounce = null;
async function fetchWeatherAndPredictForCoords(lat, lon, knownLabel = null) {
  clearTimeout(coordsFetchDebounce);
  coordsFetchDebounce = setTimeout(async () => {
    try {
      showStatusNotice(`⏳ Loading weather & solar prediction for (${lat}°, ${lon}°)…`, 'info');
      const wxUrl = knownLabel
        ? `/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&city=${encodeURIComponent(knownLabel)}`
        : `/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      const d = await fetchJ(wxUrl);
      if (d && !d.error) {
        fillFormFromWeather(d);
        updateWxStrip(d);
        const placeLabel = knownLabel || d.city || `Coordinates (${lat}°, ${lon}°)`;
        if (el('city-input') && d.city && !d.city.startsWith('Coordinates')) {
          el('city-input').value = d.city;
          clearCityError();
        }
        const res = el('lb-result');
        if (res) {
          res.classList.remove('hidden'); res.classList.add('show');
          if (el('lb-city')) el('lb-city').textContent = placeLabel;
          if (el('lb-temp')) el('lb-temp').textContent = d.temperature;
          if (el('lb-hum'))  el('lb-hum').textContent  = d.humidity;
          if (el('lb-wind')) el('lb-wind').textContent = d.wind_speed;
        }
        clr('pred-err');

        // Run both single-point ML prediction and 24-hr POA forecast + PV sizing
        await Promise.all([runPredict(), refreshChart()]);
        const nowRad = parseFloat(el('val-ens')?.textContent);
        const fc = window.lastForecastData;
        updateMapPopupAndReadout(
          placeLabel,
          lat,
          lon,
          Number.isFinite(nowRad) ? nowRad : null,
          fc?.daily_poa_kwh ?? fc?.daily_kwh ?? null,
          fc?.peak_value ?? null,
          true
        );
        showStatusNotice(`☀️ Solar prediction ready for ${placeLabel}!`, 'success');
      }
    } catch (err) {
      console.warn('Coordinates weather/prediction failed:', err);
      showStatusNotice('⚠ Could not fetch telemetry — try clicking Predict or Analyze.', 'warn');
    }
  }, 260);
}

function jumpToMapInputs() {
  const lat = parseFloat(el('map-lat-input')?.value);
  const lon = parseFloat(el('map-lon-input')?.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    showStatusNotice('⚠ Enter valid Latitude (-90 to 90) and Longitude (-180 to 180).', 'warn');
    return;
  }
  const zoom = Math.max(mapInstance ? mapInstance.getZoom() : 12, 12);
  setMapLoc(lat, lon, true, true, zoom);
}

function useMyLocationOnMap() {
  if (!navigator.geolocation) {
    showStatusNotice('⚠ GPS geolocation is not supported in this browser.', 'warn');
    return;
  }
  showStatusNotice('📡 Detecting your GPS coordinates…', 'info');
  navigator.geolocation.getCurrentPosition(
    pos => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      setMapLoc(lat, lon, true, true, 15);
    },
    err => {
      showStatusNotice('⚠ Location access denied or unavailable — search your town or click on the map.', 'warn');
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function initMapSearch() {
  const inp = el('map-search-input');
  const box = el('map-suggestions');
  if (!inp || !box) return;

  function closeMapSugs() {
    box.classList.add('hidden');
    mapActiveIdx = -1;
  }

  function pickMapSug(idx) {
    const item = mapSuggestionsList[idx];
    if (!item) return;
    inp.value = item.label || item.name;
    closeMapSugs();
    setMapLoc(item.lat, item.lon, true, true, 14, item.label || item.name);
  }

  function renderMapSugs(list, q) {
    mapSuggestionsList = list || [];
    mapActiveIdx = -1;
    if (!mapSuggestionsList.length) {
      box.innerHTML = `<div class="cb-sug-empty">No matching Indian towns/areas found for "${escapeHtml(q)}".</div>`;
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = mapSuggestionsList.map((item, idx) => {
      const sub = [item.admin1, item.country].filter(Boolean).join(', ') || 'India';
      return `
        <div class="cb-sug-item" role="option" data-idx="${idx}">
          <div class="cb-sug-left">
            <span class="cb-sug-pin">📍</span>
            <div class="cb-sug-text">
              <div class="cb-sug-name">${highlightMatch(item.name, q)}</div>
              <div class="cb-sug-sub">${escapeHtml(sub)}</div>
            </div>
          </div>
          <span class="cb-sug-coords">${Number(item.lat).toFixed(2)}°, ${Number(item.lon).toFixed(2)}°</span>
        </div>`;
    }).join('');
    box.querySelectorAll('.cb-sug-item').forEach(node => {
      node.addEventListener('pointerdown', e => {
        e.preventDefault();
        pickMapSug(parseInt(node.dataset.idx, 10));
      });
    });
    box.classList.remove('hidden');
  }

  inp.addEventListener('input', () => {
    const q = inp.value.trim();
    clearTimeout(mapSuggestTimer);
    if (!q) { closeMapSugs(); return; }
    const local = getLocalCitySuggestions(q);
    if (local.length) renderMapSugs(local, q);
    if (q.length < 2) return;
    const seq = ++mapSuggestSeq;
    mapSuggestTimer = setTimeout(async () => {
      try {
        const res = await fetchJ(`/api/city-suggest?q=${encodeURIComponent(q)}`, {}, 5000);
        if (seq !== mapSuggestSeq || inp.value.trim() !== q) return;
        const list = Array.isArray(res?.suggestions) && res.suggestions.length ? res.suggestions : local;
        renderMapSugs(list, q);
      } catch (e) {
        if (seq === mapSuggestSeq && local.length) renderMapSugs(local, q);
      }
    }, 180);
  });

  inp.addEventListener('keydown', e => {
    const isOpen = !box.classList.contains('hidden') && mapSuggestionsList.length > 0;
    if (e.key === 'ArrowDown' && isOpen) {
      e.preventDefault();
      mapActiveIdx = (mapActiveIdx + 1) % mapSuggestionsList.length;
      box.querySelectorAll('.cb-sug-item').forEach((n, i) => n.classList.toggle('active', i === mapActiveIdx));
    } else if (e.key === 'ArrowUp' && isOpen) {
      e.preventDefault();
      mapActiveIdx = (mapActiveIdx - 1 + mapSuggestionsList.length) % mapSuggestionsList.length;
      box.querySelectorAll('.cb-sug-item').forEach((n, i) => n.classList.toggle('active', i === mapActiveIdx));
    } else if (e.key === 'Escape') {
      closeMapSugs();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && mapActiveIdx >= 0) pickMapSug(mapActiveIdx);
      else if (mapSuggestionsList.length) pickMapSug(0);
    }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.map-search-wrap')) closeMapSugs();
  });

  [el('map-lat-input'), el('map-lon-input')].forEach(cInp => {
    cInp?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); jumpToMapInputs(); }
    });
  });
}

function predictFromMap() {
  const mLat = parseFloat(el('map-lat-input')?.value);
  const mLon = parseFloat(el('map-lon-input')?.value);
  const fLat = parseFloat(el('lat')?.value);
  const fLon = parseFloat(el('lon')?.value);
  const lat = Number.isFinite(mLat) ? mLat : fLat;
  const lon = Number.isFinite(mLon) ? mLon : fLon;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    showStatusNotice('📍 Please search a town/area, use GPS, click the map, or enter valid Lat & Lon first.', 'warn');
    return;
  }
  setMapLoc(lat, lon, false, false, Math.max(mapInstance ? mapInstance.getZoom() : 11, 11), pendingMapPlaceLabel);
  const pSec = el('prediction-section');
  if (pSec) pSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  fetchWeatherAndPredictForCoords(lat, lon, pendingMapPlaceLabel);
}

/* ── Fill Form From Weather Data ─────────────────────────── */
function autoOptimizeOrientation(silent = false) {
  const latStr = el('lat')?.value?.trim();
  const latVal = parseFloat(latStr);
  if (!latStr || !Number.isFinite(latVal)) {
    if (!silent) {
      showStatusNotice('📍 Select a city above or click the map first so Auto-Tilt can calculate your latitude tilt.', 'warn');
    }
    return;
  }
  const currentLat = latVal;
  const optTilt = Math.max(8, Math.min(55, Math.round(Math.abs(currentLat) * 0.87)));
  const optAzimuth = currentLat >= 0 ? 180 : 0;
  if (el('panel_tilt')) el('panel_tilt').value = optTilt;
  if (el('panel_azimuth')) el('panel_azimuth').value = optAzimuth;
  sysConfig.tilt = optTilt;
  sysConfig.azimuth = optAzimuth;
  if (!silent) {
    const dirLabel = optAzimuth === 180 ? '180° South (N. Hemisphere)' : '0° North (S. Hemisphere)';
    showStatusNotice(`🧭 Optimized for ${currentLat.toFixed(2)}°: ${optTilt}° tilt · ${dirLabel}`, 'info');
    if (el('lon')?.value?.trim()) refreshChart();
  }
}

function onTiltAzimuthChange() {
  const t = parseFloat(el('panel_tilt')?.value);
  const a = parseFloat(el('panel_azimuth')?.value);
  if (Number.isFinite(t)) sysConfig.tilt = Math.max(0, Math.min(90, t));
  if (Number.isFinite(a)) sysConfig.azimuth = Math.max(0, Math.min(360, a));
  if (el('lat')?.value?.trim() && el('lon')?.value?.trim()) {
    refreshChart();
  }
}

function fillFormFromWeather(d) {
  const prevLat = parseFloat(el('lat')?.value);
  const map = {
    temperature: d.temperature, pressure: d.pressure,
    humidity: d.humidity, wind_dir: d.wind_dir,
    speed: d.wind_speed, hour: d.hour, day: d.day, month: d.month,
    lat: d.lat, lon: d.lon,
  };
  for (const [id, val] of Object.entries(map)) {
    const inp = el(id);
    if (inp && val != null) inp.value = val;
  }
  window.liveTzName = d.tz_name || 'Asia/Kolkata';
  // Automatically adjust default hemisphere azimuth when crossing the equator
  if (d.lat != null && Number.isFinite(d.lat)) {
    const newAz = d.lat >= 0 ? 180 : 0;
    const curAz = parseFloat(el('panel_azimuth')?.value);
    if (!Number.isFinite(prevLat) || (prevLat >= 0) !== (d.lat >= 0) || curAz === 180 || curAz === 0) {
      if (el('panel_azimuth')) el('panel_azimuth').value = newAz;
      sysConfig.azimuth = newAz;
    }
    const optTilt = Math.max(8, Math.min(55, Math.round(Math.abs(d.lat) * 0.87)));
    if (el('panel_tilt')) el('panel_tilt').value = optTilt;
    sysConfig.tilt = optTilt;
  }
  if (mapInstance && d.lat != null && d.lon != null) {
    setMapLoc(d.lat, d.lon, false, false, Math.max(mapInstance.getZoom(), 11));
  }
}

/* ── City Search Error & Autocomplete Suggestions ────────── */
const DEFAULT_CITY_PLACEHOLDER = 'Enter a city (e.g., Tirupati, Bengaluru, Hyderabad)';
// Restrict autocomplete suggestions to India ('IN'). Set to null to enable worldwide later.
const SUGGEST_COUNTRY_FILTER = 'IN';
let citySuggestTimer   = null;
let citySuggestSeq     = 0;
let activeSuggestIdx   = -1;
let currentSuggestions = [];
let selectedCityMeta   = null;

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function showCityError(msg = 'Please enter a city name (e.g., Tirupati, Hyderabad)') {
  const wrap = el('city-input-wrap');
  const inp  = el('city-input');
  closeCitySuggestions();
  if (inp) {
    inp.placeholder = msg;
    inp.focus();
  }
  if (wrap) {
    wrap.classList.remove('cb-input-error');
    void wrap.offsetWidth; // restart shake animation on repeated clicks
    wrap.classList.add('cb-input-error');
  }
}

function clearCityError() {
  const wrap = el('city-input-wrap');
  const inp  = el('city-input');
  if (wrap) wrap.classList.remove('cb-input-error');
  if (inp && inp.placeholder !== DEFAULT_CITY_PLACEHOLDER) {
    inp.placeholder = DEFAULT_CITY_PLACEHOLDER;
  }
}

function getLocalCitySuggestions(query) {
  const ql = (query || '').toLowerCase().trim();
  if (!ql) return [];
  const seenCoords = new Set();
  const matches = [];
  for (const [k, v] of Object.entries(CITY_DB)) {
    if (SUGGEST_COUNTRY_FILTER && (v.country || '').toUpperCase() !== SUGGEST_COUNTRY_FILTER) continue;
    if (k.includes(ql)) {
      const ck = `${v.lat.toFixed(1)},${v.lon.toFixed(1)}`;
      if (seenCoords.has(ck)) continue;
      seenCoords.add(ck);
      const name = k.replace(/\b\w/g, ch => ch.toUpperCase());
      matches.push({
        name,
        admin1: '',
        country: v.country || '',
        label: v.country ? `${name}, ${v.country}` : name,
        lat: v.lat,
        lon: v.lon,
        source: 'local',
        _starts: k.startsWith(ql) ? 0 : 1,
      });
    }
  }
  matches.sort((a, b) => a._starts - b._starts || a.name.localeCompare(b.name));
  return matches.slice(0, 6);
}

function highlightMatch(text, query) {
  const safe = escapeHtml(text);
  const q = (query || '').trim();
  if (!q) return safe;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return safe;
  return (
    escapeHtml(text.slice(0, idx)) +
    `<span class="cb-sug-match">${escapeHtml(text.slice(idx, idx + q.length))}</span>` +
    escapeHtml(text.slice(idx + q.length))
  );
}

function renderCitySuggestions(list, query) {
  const box = el('city-suggestions');
  const inp = el('city-input');
  if (!box) return;
  currentSuggestions = list || [];
  activeSuggestIdx = -1;

  if (!currentSuggestions.length) {
    const scope = SUGGEST_COUNTRY_FILTER === 'IN' ? 'Indian cities' : 'cities';
    box.innerHTML = `<div class="cb-sug-empty">No matching ${scope} found for "${escapeHtml(query)}" — try another city name.</div>`;
    box.classList.remove('hidden');
    if (inp) inp.setAttribute('aria-expanded', 'true');
    return;
  }

  box.innerHTML = currentSuggestions.map((item, idx) => {
    const sub = [item.admin1, item.country].filter(Boolean).join(', ') || 'Global Location';
    return `
      <div class="cb-sug-item" role="option" data-idx="${idx}" aria-selected="false">
        <div class="cb-sug-left">
          <span class="cb-sug-pin">📍</span>
          <div class="cb-sug-text">
            <div class="cb-sug-name">${highlightMatch(item.name, query)}</div>
            <div class="cb-sug-sub">${escapeHtml(sub)}</div>
          </div>
        </div>
        <span class="cb-sug-coords">${Number(item.lat).toFixed(2)}°, ${Number(item.lon).toFixed(2)}°</span>
      </div>`;
  }).join('');

  box.querySelectorAll('.cb-sug-item').forEach(node => {
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // prevent input blur before selection completes
      const idx = parseInt(node.dataset.idx, 10);
      selectCitySuggestion(idx);
    });
  });

  box.classList.remove('hidden');
  if (inp) inp.setAttribute('aria-expanded', 'true');
}

function closeCitySuggestions() {
  const box = el('city-suggestions');
  const inp = el('city-input');
  if (box) box.classList.add('hidden');
  if (inp) inp.setAttribute('aria-expanded', 'false');
  activeSuggestIdx = -1;
}

function updateActiveSuggestionHighlight() {
  const box = el('city-suggestions');
  if (!box) return;
  const items = box.querySelectorAll('.cb-sug-item');
  items.forEach((node, idx) => {
    const isAct = idx === activeSuggestIdx;
    node.classList.toggle('active', isAct);
    node.setAttribute('aria-selected', isAct ? 'true' : 'false');
    if (isAct) node.scrollIntoView({ block: 'nearest' });
  });
}

function selectCitySuggestion(idx) {
  const item = currentSuggestions[idx];
  if (!item) return;
  const inp = el('city-input');
  selectedCityMeta = item;
  if (inp) inp.value = item.label || item.name;
  clearCityError();
  closeCitySuggestions();
  fetchCity(item);
}

function initCityAutocomplete() {
  const inp = el('city-input');
  if (!inp) return;

  inp.addEventListener('input', () => {
    selectedCityMeta = null;
    clearCityError();
    const q = inp.value.trim();
    clearTimeout(citySuggestTimer);
    if (!q) {
      closeCitySuggestions();
      return;
    }

    // Show instant local suggestions immediately
    const local = getLocalCitySuggestions(q);
    if (local.length) renderCitySuggestions(local, q);

    if (q.length < 2) return;
    const seq = ++citySuggestSeq;
    citySuggestTimer = setTimeout(async () => {
      try {
        const res = await fetchJ(`/api/city-suggest?q=${encodeURIComponent(q)}`, {}, 5000);
        if (seq !== citySuggestSeq) return; // stale response
        if (inp.value.trim() !== q) return;
        const merged = Array.isArray(res?.suggestions) && res.suggestions.length ? res.suggestions : local;
        renderCitySuggestions(merged, q);
      } catch (e) {
        if (seq === citySuggestSeq && local.length) renderCitySuggestions(local, q);
      }
    }, 180);
  });

  inp.addEventListener('keydown', (e) => {
    const box = el('city-suggestions');
    const isOpen = box && !box.classList.contains('hidden') && currentSuggestions.length > 0;
    if (e.key === 'ArrowDown' && isOpen) {
      e.preventDefault();
      activeSuggestIdx = (activeSuggestIdx + 1) % currentSuggestions.length;
      updateActiveSuggestionHighlight();
    } else if (e.key === 'ArrowUp' && isOpen) {
      e.preventDefault();
      activeSuggestIdx = (activeSuggestIdx - 1 + currentSuggestions.length) % currentSuggestions.length;
      updateActiveSuggestionHighlight();
    } else if (e.key === 'Escape') {
      closeCitySuggestions();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && activeSuggestIdx >= 0) {
        selectCitySuggestion(activeSuggestIdx);
      } else {
        closeCitySuggestions();
        fetchCity();
      }
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.cb-autocomplete-wrap')) {
      closeCitySuggestions();
    }
  });
}

/* ── Fetch City Weather (with 3-layer fallback) ──────────── */
async function fetchCity(pickedMeta = null) {
  const inp  = el('city-input');
  const city = (inp?.value || '').trim();
  if (!city) {
    showCityError('Please enter a city name (e.g., Tirupati, Hyderabad)');
    return;
  }
  clearCityError();
  closeCitySuggestions();

  const meta = pickedMeta || selectedCityMeta;
  const btn = el('city-btn');
  if (btn) btn.textContent = '⏳ Loading…';
  clr('pred-err');

  let d = null;
  let isEstimated = false;

  // Layer 1: Live backend (use exact lat/lon if user picked a suggestion)
  try {
    const url = (meta && Number.isFinite(meta.lat) && Number.isFinite(meta.lon))
      ? `/api/weather?lat=${encodeURIComponent(meta.lat)}&lon=${encodeURIComponent(meta.lon)}&city=${encodeURIComponent(meta.name)}&country=${encodeURIComponent(meta.country || '')}`
      : `/api/weather?city=${encodeURIComponent(city)}`;
    d = await fetchJ(url);
    if (d.error) throw new Error(d.error);
    isEstimated = d.estimated || false;
    // Show notice if estimated
    if (isEstimated || d.source === 'offline-db') {
      showStatusNotice(`📡 Live API unavailable — showing ${d.source === 'offline-db' ? 'offline database' : 'estimated'} data for ${d.city}`, 'warn');
    }
    if (d.notice) {
      showStatusNotice(d.notice, 'warn');
    }
  } catch (e) {
    // Layer 2: Client-side city DB
    const local = findCityLocal(city);
    if (local) {
      const now = new Date();
      d = {
        city: city.charAt(0).toUpperCase() + city.slice(1).toLowerCase(),
        country: local.country,
        description: local.description + ' (Offline)',
        temperature: local.temperature, pressure: local.pressure,
        humidity: local.humidity, wind_dir: local.wind_dir,
        wind_speed: local.wind_speed, lat: local.lat, lon: local.lon,
        hour: now.getHours(), day: now.getDate(), month: now.getMonth() + 1,
        tz_name: 'Asia/Kolkata', estimated: true, source: 'client-db',
      };
      isEstimated = true;
      showStatusNotice(`📴 Offline mode — showing local database data for ${d.city}`, 'warn');
    } else {
      // Layer 3: Generic synthetic estimate — never leave user stranded
      const now = new Date();
      d = {
        city: city.charAt(0).toUpperCase() + city.slice(1).toLowerCase(),
        country: '', description: 'Estimated',
        temperature: 85, pressure: 29.80, humidity: 55,
        wind_dir: 200, wind_speed: 9,
        lat: parseFloat(el('lat')?.value) || 13.6288,
        lon: parseFloat(el('lon')?.value) || 79.4192,
        hour: now.getHours(), day: now.getDate(), month: now.getMonth() + 1,
        tz_name: 'Asia/Kolkata', estimated: true, source: 'synthetic',
      };
      isEstimated = true;
      showStatusNotice(`📍 City "${city}" not found — using estimated values. Check spelling or try a nearby major city.`, 'warn');
    }
  }

  // Apply data to form
  fillFormFromWeather(d);

  // Update city result bar
  const res = el('lb-result');
  if (res) {
    res.classList.remove('hidden'); res.classList.add('show');
    el('lb-city').textContent = `${d.city}${d.country ? ', ' + d.country : ''}${isEstimated ? ' ✦ Est.' : ''}`;
    el('lb-temp').textContent = d.temperature;
    el('lb-hum').textContent  = d.humidity;
    el('lb-wind').textContent = d.wind_speed;
  }

  updateWxStrip(d);

  // Keep prediction manual: reset results so user manually clicks "Predict Solar Radiation"
  el('idle')?.style.removeProperty('display');
  el('results-wrap')?.classList.add('hidden');
  const idleHint = document.querySelector('.idle-hint');
  if (idleHint) {
    idleHint.textContent = `Weather loaded for ${d.city}! Click Predict Solar Radiation below ↓`;
    idleHint.style.color = '#F59E0B';
    idleHint.style.fontWeight = '700';
  }

  refreshChart();

  if (btn) btn.textContent = '☁️ Fetch Weather';
}

function updateWxStrip(d) {
  const m = {
    'ws-temp':  d.temperature + '°F',
    'ws-hum':   d.humidity    + '%',
    'ws-wind':  (d.wind_speed || d.wind_speed) + ' mph',
    'ws-press': d.pressure    + '"',
    'ws-dir':   degCompass(d.wind_dir)
  };
  for (const [id, v] of Object.entries(m)) {
    const c = el(id);
    if (c) {
      const val = c.querySelector('.wx-val');
      if (val) val.textContent = v;
    }
  }
}

function degCompass(deg) {
  return ['N','NE','E','SE','S','SW','W','NW'][Math.round((+deg) / 45) % 8] || '—';
}

/* ── Single Prediction ───────────────────────────────────── */
async function runPredict() {
  clr('pred-err');
  const btn = el('pred-btn');

  const tempVal  = el('temperature')?.value?.trim();
  const pressVal = el('pressure')?.value?.trim();
  const humVal   = el('humidity')?.value?.trim();

  if (!tempVal || !pressVal || !humVal) {
    err('pred-err', 'Please fetch weather for a city above or click on the map to load live meteorological data first.');
    if (btn) btn.textContent = '⚡ \u00a0Predict Solar Radiation';
    return;
  }

  if (btn) btn.textContent = '⏳ Predicting…';

  const parsedLat   = parseFloat(el('lat')?.value);
  const parsedLon   = parseFloat(el('lon')?.value);
  const parsedHour  = parseInt(el('hour')?.value, 10);
  const parsedDay   = parseInt(el('day')?.value, 10);
  const parsedMonth = parseInt(el('month')?.value, 10);
  const parsedWdir  = parseFloat(el('wind_dir')?.value);
  const parsedSpd   = parseFloat(el('speed')?.value);

  const lat   = Number.isFinite(parsedLat)   ? parsedLat   : 13.6288;
  const lon   = Number.isFinite(parsedLon)   ? parsedLon   : 79.4192;
  const hour  = Number.isFinite(parsedHour)  ? parsedHour  : (new Date().getHours());
  const day   = Number.isFinite(parsedDay)   ? parsedDay   : (new Date().getDate());
  const month = Number.isFinite(parsedMonth) ? parsedMonth : (new Date().getMonth() + 1);

  const payload = {
    temperature: parseFloat(tempVal),
    pressure:    parseFloat(pressVal),
    humidity:    parseFloat(humVal),
    wind_dir:    Number.isFinite(parsedWdir) ? parsedWdir : 180,
    speed:       Number.isFinite(parsedSpd)  ? parsedSpd  : 5,
    hour, day, month,
    year: new Date().getFullYear(), lat, lon,
    tz_name: window.liveTzName || 'Asia/Kolkata',
    use_live: false,
  };

  let d = null;
  try {
    d = await fetchJ('/api/predict', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (d.error) throw new Error(d.error);
  } catch (e) {
    // Client-side fallback: physics model
    const syn = clearSkySolar(lat, month, hour);
    d = {
      random_forest: +(syn * 0.97).toFixed(2),
      xgboost:       +(syn * 1.03).toFixed(2),
      ensemble:      +syn.toFixed(2),
      estimated:     true,
    };
    showStatusNotice('📊 Prediction server unavailable — showing physics-based estimate', 'warn');
  }

  el('idle')?.style.setProperty('display', 'none');
  el('results-wrap')?.classList.remove('hidden');

  el('val-rf').textContent  = d.random_forest?.toFixed(2) || '—';
  el('val-xgb').textContent = d.xgboost?.toFixed(2)       || '—';
  el('val-ens').textContent = d.ensemble?.toFixed(2)       || '—';

  const pct = Math.min(((d.ensemble || 0) / 1400) * 100, 100);
  setTimeout(() => {
    if (el('gauge'))      el('gauge').style.width     = pct.toFixed(1) + '%';
    if (el('gauge-pct')) el('gauge-pct').textContent  = pct.toFixed(0) + '%';
  }, 200);

  const cls  = classifyRad(d.ensemble || 0);
  const wrap = el('radiation-class-wrap');
  if (wrap) wrap.innerHTML = `
    <div class="rad-badge" style="background:${cls.bg};border-color:${cls.border};color:${cls.color}">
      <span class="rad-badge-emoji">${cls.emoji}</span>
      <div>
        <div class="rad-badge-label">${cls.label.toUpperCase()} RADIATION</div>
        <div class="rad-badge-sub">Ensemble: ${(d.ensemble || 0).toFixed(1)} W/m²${d.estimated ? ' · Estimated' : ''}</div>
      </div>
    </div>`;

  /* ── Solar Panel Suitability Score ── */
  (function renderSuitability(radiation, humArg, hourArg) {
    const card = el('suitability-card');
    if (!card) return;
    card.classList.remove('hidden');

    // Score calculation (0-100)
    const radScore  = Math.min((radiation / 1200) * 50, 50);
    const parsedHum = parseFloat(el('humidity')?.value);
    const hum       = Number.isFinite(parsedHum) ? parsedHum : 55;
    const humScore  = ((100 - hum) / 100) * 20;
    const parsedHr  = parseInt(el('hour')?.value, 10);
    const h         = Number.isFinite(parsedHr) ? parsedHr : (hourArg ?? 12);
    const peakDist  = Math.abs(h - 12);
    const timeScore = Math.max(0, (6 - peakDist) / 6) * 30;

    let total = Math.round(radScore + humScore + timeScore);
    if (radiation < 10) total = Math.min(12, Math.round(radScore * 2));

    let label, icon, color, barColor, advice;
    if (total >= 80) {
      label = 'Excellent — Ideal for Solar';
      icon  = '🔆'; color = '#10B981'; barColor = '#10B981';
      advice = 'Maximum energy generation expected. Best time to run high-load appliances.';
    } else if (total >= 60) {
      label = 'Good — Recommended';
      icon  = '☀️'; color = '#F59E0B'; barColor = '#F59E0B';
      advice = 'Good solar output. Panels will perform well in these conditions.';
    } else if (total >= 40) {
      label = 'Average — Moderate Output';
      icon  = '⛅'; color = '#38BDF8'; barColor = '#38BDF8';
      advice = 'Partial generation expected. Battery storage recommended for this period.';
    } else if (total >= 20) {
      label = 'Poor — Low Output';
      icon  = '🌥️'; color = '#94A3B8'; barColor = '#64748B';
      advice = 'Low solar yield. Rely on grid or battery backup during this period.';
    } else {
      label = 'Not Suitable — Negligible';
      icon  = '🌑'; color = '#64748B'; barColor = '#475569';
      advice = 'Near-zero output. Nighttime or heavily overcast conditions detected.';
    }

    el('suit-icon').textContent   = icon;
    el('suit-label').textContent  = label;
    el('suit-score').textContent  = total;
    el('suit-score').style.color  = color;
    setTimeout(() => {
      const bar = el('suit-bar');
      if (bar) { bar.style.width = total + '%'; bar.style.background = barColor; }
    }, 200);

    const estDaily = ((radiation / 1000) * 5 * 0.86).toFixed(2);
    const rating   = total >= 80 ? '★★★★★' : total >= 60 ? '★★★★☆' : total >= 40 ? '★★★☆☆' : total >= 20 ? '★★☆☆☆' : '★☆☆☆☆';

    el('suit-details').innerHTML = `
      <div class="suit-detail-item">
        <div class="suit-detail-label">SUITABILITY RATING</div>
        <div class="suit-detail-val" style="color:${color}">${rating}</div>
      </div>
      <div class="suit-detail-item">
        <div class="suit-detail-label">EST. DAILY YIELD (1kWp)</div>
        <div class="suit-detail-val">${estDaily} kWh</div>
      </div>
      <div class="suit-detail-item" style="grid-column:1/-1">
        <div class="suit-detail-label">RECOMMENDATION</div>
        <div class="suit-detail-val" style="font-size:0.8rem;font-weight:500">${advice}</div>
      </div>`;
  })(d.ensemble || 0, null, hour);

  if (btn) btn.textContent = '⚡ \u00a0Predict Solar Radiation';
}

/* ── 24-Hour Forecast Chart (with synthetic fallback) ─────── */
async function refreshChart() {
  clr('chart-err');
  const btn = el('analyze-btn');
  if (btn) btn.textContent = '⏳ Loading…';
  if (chartRequestInFlight) { if (btn) btn.textContent = '📈 Analyze 24h Profile'; return; }
  chartRequestInFlight = true;

  const latStr = el('lat')?.value?.trim();
  const lonStr = el('lon')?.value?.trim();
  if (!latStr || !lonStr) {
    chartRequestInFlight = false;
    showStatusNotice('📍 Please enter Latitude & Longitude or click a location on the map below first.', 'warn');
    if (btn) btn.textContent = '📈 Analyze 24h Profile';
    el('lat')?.focus();
    return;
  }
  const lat = parseFloat(latStr);
  const lon = parseFloat(lonStr);
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    chartRequestInFlight = false;
    showStatusNotice('⚠ Please enter valid coordinates (Lat: -90 to 90, Lon: -180 to 180).', 'warn');
    if (btn) btn.textContent = '📈 Analyze 24h Profile';
    return;
  }

  try {
    const parsedMonth = parseInt(el('month')?.value, 10);
    const month = Number.isFinite(parsedMonth) ? parsedMonth : (new Date().getMonth() + 1);
    const parsedTilt = parseFloat(el('panel_tilt')?.value);
    const parsedAz   = parseFloat(el('panel_azimuth')?.value);
    const parsedEff  = parseFloat(el('panel_efficiency_pct')?.value);
    const defaultAz  = lat >= 0 ? 180 : 0;

    const payload = {
      lat, lon,
      panel_tilt:       Number.isFinite(parsedTilt) ? parsedTilt : Math.max(8, Math.min(55, Math.round(Math.abs(lat) * 0.87))),
      panel_azimuth:    Number.isFinite(parsedAz)   ? parsedAz   : defaultAz,
      panel_efficiency: (Number.isFinite(parsedEff) ? parsedEff  : 20) / 100,
      month,
    };

    let d = null;

    // Layer 1: Backend API
    try {
      d = await fetchJ('/api/hourly-prediction', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }, 28000);
      if (d.error) throw new Error(d.error);
      if (d.estimated) {
        showStatusNotice('📊 Live weather API unavailable — showing dataset-based estimate', 'warn');
      }
    } catch (e) {
      // Layer 2: Client-side synthetic solar model
      const syn = generateSyntheticForecast(lat, lon, month);
      d = {
        times:                    syn.times,
        poa_ensemble_predictions: syn.poa,
        ghi_ensemble_predictions: syn.ghi,
        rf_predictions:           syn.rf,
        xgb_predictions:          syn.xgb,
        nasa_poa_predictions:     [],
        ensemble_predictions:     syn.poa,
        daily_poa_kwh:            syn.daily_poa_kwh,
        daily_ghi_kwh:            syn.daily_ghi_kwh,
        daily_kwh:                syn.daily_poa_kwh,
        peak_value:               syn.peak_value,
        peak_hour:                syn.peak_hour,
        productive_hours:         syn.productive_hours,
        weather_source:           'synthetic-clearsky',
        estimated:                true,
        weather_hourly:           [],
      };
      showStatusNotice('📡 Offline — chart shows physics-based clear-sky estimate (no live data)', 'warn');
    }

    window.lastForecastData = d;

    const poa    = d.poa_ensemble_predictions || d.ensemble_predictions || [];
    const ghi    = d.ghi_ensemble_predictions || [];
    const nasa   = d.nasa_poa_predictions     || d.nasa_ghi_predictions || [];
    const labels = d.times || poa.map((_, i) => `H${i}`);

    buildChart(labels, poa, ghi, nasa);
    updateSimpleUsageSimulation();

    const footer = el('chart-footer');
    if (footer) {
      const src = d.weather_source || 'open-meteo';
      const est = d.estimated ? ' <span style="color:#F59E0B;font-size:0.72em">(Estimated)</span>' : '';
      footer.innerHTML =
        `📍 Daily POA: <strong>${d.daily_poa_kwh ?? d.daily_kwh ?? '—'} kWh/m²</strong> &nbsp;·&nbsp; ` +
        `Peak: <strong>${d.peak_value} W/m²</strong> &nbsp;·&nbsp; ` +
        `Productive: <strong>${d.productive_hours}h</strong> &nbsp;·&nbsp; ` +
        `Source: ${src}${est}`;
    }

    // Update 3 Forecast Highlight Metric Cards
    const peakVal  = Math.round(d.peak_value ?? (poa.length ? Math.max(...poa) : 0));
    const dailyKwh = Number(d.daily_poa_kwh ?? d.daily_kwh ?? (poa.length ? poa.reduce((a, b) => a + b, 0) / 1000 : 0)).toFixed(2);
    if (el('fc-peak-val')) el('fc-peak-val').textContent = `${peakVal} W/m²`;
    if (el('fc-energy-val')) el('fc-energy-val').textContent = `${dailyKwh} kWh/m²`;

    // Sync map readout silently when forecast updates from anywhere
    const ensNow = parseFloat(el('val-ens')?.textContent);
    const lblCity = el('lb-city')?.textContent?.replace(' ✦ Est.', '') || `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
    updateMapPopupAndReadout(lblCity, lat.toFixed(4), lon.toFixed(4), Number.isFinite(ensNow) ? ensNow : null, dailyKwh, peakVal, false);

    let wStart = Number.isFinite(d.best_window_start) ? d.best_window_start : null;
    let wEnd   = Number.isFinite(d.best_window_end)   ? d.best_window_end   : null;
    if (wStart == null || wEnd == null) {
      const pIdx = Number.isFinite(d.peak_hour) ? d.peak_hour : (poa.length ? poa.indexOf(Math.max(...poa)) : 12);
      wStart = Math.max(0, pIdx - 1);
      wEnd   = Math.min(labels.length - 1, pIdx + 1);
    }
    if (el('fc-window-val') && labels.length) {
      el('fc-window-val').textContent = d.productive_hours > 0 ? `${labels[wStart]} – ${labels[wEnd]}` : 'Low / Night';
    }

    const gInsight = el('graph-insight');
    if (gInsight && labels.length && d.productive_hours > 0) {
      gInsight.classList.remove('hidden');
      const tStart = labels[wStart] || 'Morning';
      const tEnd   = labels[wEnd]   || 'Afternoon';
      el('graph-insight-txt').innerHTML = `👉 <strong>Optimal Generation Window:</strong> Peak solar output is expected between <span style="color: #10B981; font-weight: 700;">${tStart} – ${tEnd}</span> (${d.productive_hours} productive hrs).`;
    } else if (gInsight) {
      gInsight.classList.remove('hidden');
      el('graph-insight-txt').innerHTML = `<strong>Best Use Insight:</strong> Low solar energy availability. Not ideal for heavy power generation.`;
    }
  } finally {
    chartRequestInFlight = false;
    if (btn) btn.textContent = '📈 Analyze 24h Profile';
  }
}

/* ── Build Chart ────────────────────────────────────────── */
function buildChart(labels, poa, ghi, nasa) {
  const ctx = el('loc-chart');
  if (!ctx) return;
  if (locChart) { locChart.destroy(); locChart = null; }

  const datasets = [
    {
      label: 'POA — Tilted Panel',
      data:  poa,
      borderColor: '#F59E0B',
      backgroundColor: 'rgba(245,158,11,0.10)',
      borderWidth: 2.5,
      pointBackgroundColor: '#F59E0B',
      pointRadius: 3, pointHoverRadius: 6,
      tension: 0.35, fill: true, pointStyle: 'circle', order: 1
    }
  ];

  if (ghi?.length && ghi.some(v => v > 0)) datasets.push({
    label: 'GHI Ensemble',
    data:  ghi,
    borderColor: '#22D3EE', backgroundColor: 'transparent',
    borderWidth: 1.8, borderDash: [5, 4],
    pointRadius: 2, pointHoverRadius: 5,
    tension: 0.35, fill: false, pointStyle: 'circle', order: 2
  });

  if (nasa?.length && nasa.some(v => v > 0)) datasets.push({
    label: 'NASA POWER Ref',
    data:  nasa,
    borderColor: '#34D399', backgroundColor: 'transparent',
    borderWidth: 1.5, borderDash: [2, 5],
    pointRadius: 2, pointHoverRadius: 5,
    tension: 0.35, fill: false, pointStyle: 'circle', order: 3
  });

  const isMob = window.innerWidth <= 640;

  locChart = new Chart(ctx.getContext('2d'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          labels: {
            color: '#94A3B8',
            font: { family: 'Space Mono', size: isMob ? 9 : 10 },
            usePointStyle: true,
            pointStyle: 'line',
            boxWidth: isMob ? 14 : 20, boxHeight: 2, padding: isMob ? 10 : 16
          }
        },
        tooltip: {
          backgroundColor: '#0C1322',
          borderColor: 'rgba(245,158,11,0.2)',
          borderWidth: 1,
          titleColor: '#F59E0B',
          bodyColor:  '#CBD5E1',
          titleFont: { family: 'Space Mono', size: 11 },
          bodyFont:  { family: 'Space Mono', size: 10 },
          padding: 12,
          callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y} W/m²` }
        }
      },
      scales: {
        x: {
          ticks: { color: '#64748B', font: { family: 'Space Mono', size: isMob ? 8 : 9 }, maxRotation: isMob ? 40 : 45, autoSkip: true, maxTicksLimit: isMob ? 6 : 8 },
          grid:  { color: 'rgba(255,255,255,0.04)' }
        },
        y: {
          beginAtZero: true,
          ticks: { color: '#64748B', font: { family: 'Space Mono', size: isMob ? 8 : 9 } },
          grid:  { color: 'rgba(255,255,255,0.05)' }
        }
      }
    }
  });
}

function initDefaultChart() {
  const labels = ['12 AM','2 AM','4 AM','6 AM','8 AM','10 AM','12 PM','2 PM','4 PM','6 PM','8 PM','10 PM'];
  buildChart(labels, [], [], []);
  const f = el('chart-footer');
  if (f) f.innerHTML = '📍 <em>Select coordinates on the map below or enter Latitude &amp; Longitude above, then click Analyze.</em>';
  const gInsight = el('graph-insight');
  if (gInsight) gInsight.classList.add('hidden');
}

/* ── Model Metrics ───────────────────────────────────────── */
async function loadMetrics() {
  try {
    const d = await fetchJ('/api/metrics');
    if (!d.metrics) return;
    currentMetrics = d;
    const rf  = d.metrics.random_forest || {};
    const xgb = d.metrics.xgboost       || {};
    const ens = d.metrics.ensemble      || {};

    if (el('tbl-rf-r2'))   el('tbl-rf-r2').textContent   = rf.r2   != null ? rf.r2.toFixed(3) : '0.953';
    if (el('tbl-rf-rmse')) el('tbl-rf-rmse').textContent = rf.rmse != null ? Number(rf.rmse).toFixed(1) : '63.5';
    if (el('tbl-rf-mae'))  el('tbl-rf-mae').textContent  = rf.mae  != null ? Number(rf.mae).toFixed(1) : '39.3';

    if (el('tbl-xgb-r2'))   el('tbl-xgb-r2').textContent   = xgb.r2   != null ? xgb.r2.toFixed(3) : '0.965';
    if (el('tbl-xgb-rmse')) el('tbl-xgb-rmse').textContent = xgb.rmse != null ? Number(xgb.rmse).toFixed(1) : '54.9';
    if (el('tbl-xgb-mae'))  el('tbl-xgb-mae').textContent  = xgb.mae  != null ? Number(xgb.mae).toFixed(1) : '34.3';

    const ensR2   = ens.r2   != null ? ens.r2 : ((rf.r2 || 0.953) + (xgb.r2 || 0.965)) / 2;
    const ensRmse = ens.rmse != null ? Number(ens.rmse).toFixed(1) : (((rf.rmse || 63.5) + (xgb.rmse || 54.9)) / 2).toFixed(1);
    const ensMae  = ens.mae  != null ? Number(ens.mae).toFixed(1)  : (((rf.mae  || 39.3) + (xgb.mae  || 34.3)) / 2).toFixed(1);
    if (el('tbl-ens-r2'))   el('tbl-ens-r2').textContent   = ensR2.toFixed(3);
    if (el('tbl-ens-rmse')) el('tbl-ens-rmse').textContent = ensRmse;
    if (el('tbl-ens-mae'))  el('tbl-ens-mae').textContent  = ensMae;

    const best = Math.max(rf.r2 || 0, xgb.r2 || 0, ens.r2 || 0);
    const bestStr = (best * 100).toFixed(0) + '%';
    if (el('hero-r2')) el('hero-r2').textContent = bestStr;
    if (el('ams-acc-val')) el('ams-acc-val').textContent = bestStr;
    renderFI('rf');
  } catch (e) { /* metrics not critical — silently skip */ }
}

function switchTab(m) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el('tab-' + m)?.classList.add('active');
  if (el('fi-title')) el('fi-title').textContent = `Feature Importance — ${m === 'rf' ? 'Random Forest' : 'XGBoost'}`;
  renderFI(m);
}

function renderFI(model) {
  if (!currentMetrics?.importance) return;
  const imp = currentMetrics.importance[model];
  if (!imp) return;
  const sorted = Object.entries(imp).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max    = sorted[0][1];
  el('imp-bars').innerHTML = sorted.map(([k, v]) => {
    const bar = Math.round((v / max) * 100);
    const pct = Math.round(v * 100);
    return `<div class="imp-row">
      <div class="imp-lbl" title="${k}">${k}</div>
      <div class="imp-track"><div class="imp-fill" style="width:0%" data-w="${bar}"></div></div>
      <div class="imp-pct">${pct}%</div>
    </div>`;
  }).join('');
  setTimeout(() => {
    document.querySelectorAll('.imp-fill').forEach(b => b.style.width = b.dataset.w + '%');
  }, 60);
}

/* ── Shared Export / Report Data Snapshot ─────────────────── */
function csvCell(val) {
  const s = val == null ? '' : String(val);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildExportSnapshot() {
  const d = window.lastForecastData;
  const sim = sysConfig.lastSimResult;
  const times = d?.times || sim?.times || [];
  const latStr = el('lat')?.value?.trim() || '';
  const lonStr = el('lon')?.value?.trim() || '';
  const rawCity = (el('lb-city')?.textContent || '').replace(/\s*✦\s*Est\./g, '').trim();
  const mapPlace = (el('map-place-name')?.textContent || '').trim();
  const typedCity = (el('city-input')?.value || '').trim();
  const place = (rawCity && rawCity !== '—')
    ? rawCity
    : (mapPlace && mapPlace !== 'Selected Location' ? mapPlace : (typedCity || (latStr && lonStr ? `${latStr}, ${lonStr}` : 'Not Selected')));

  const meta = CURRENCY_META[sysConfig.currency] || CURRENCY_META.INR;
  const poa  = d?.poa_ensemble_predictions || d?.ensemble_predictions || sim?.poaList || [];
  const ghi  = d?.ghi_ensemble_predictions || [];
  const rf   = d?.rf_predictions           || [];
  const xgb  = d?.xgb_predictions          || [];
  const nasa = d?.nasa_poa_predictions     || d?.nasa_ghi_predictions || [];
  const wx   = d?.weather_hourly           || [];
  const dailyPoaKwh = Number(d?.daily_poa_kwh ?? d?.daily_kwh ?? (poa.length ? poa.reduce((a, b) => a + Number(b || 0), 0) / 1000 : 0)).toFixed(2);
  const peakWm2 = Math.round(d?.peak_value ?? (poa.length ? Math.max(...poa) : 0));

  return {
    ready: times.length > 0,
    generatedAt: new Date().toLocaleString(),
    dateIso: new Date().toISOString().slice(0, 10),
    place,
    lat: latStr || '—',
    lon: lonStr || '—',
    tilt: el('panel_tilt')?.value || '16',
    azimuth: el('panel_azimuth')?.value || '180',
    weatherSource: d?.weather_source || 'open-meteo',
    peakWm2,
    dailyPoaKwh,
    bestWindow: el('fc-window-val')?.textContent || '—',
    instantRf: el('val-rf')?.textContent || '—',
    instantXgb: el('val-xgb')?.textContent || '—',
    instantEns: el('val-ens')?.textContent || '—',
    suitScore: el('suit-score')?.textContent || '—',
    suitLabel: el('suit-label')?.textContent || '—',
    tempF: el('temperature')?.value || '—',
    pressure: el('pressure')?.value || '—',
    humidity: el('humidity')?.value || '—',
    windSpeed: el('speed')?.value || '—',
    windDir: el('wind_dir')?.value || '—',
    currencySym: meta.sym,
    currencyCode: sysConfig.currency,
    kwp: sim ? sim.kwp.toFixed(1) : ((sysConfig.panelCount * sysConfig.panelWatt) / 1000).toFixed(1),
    sim,
    times, poa, ghi, rf, xgb, nasa, wx,
  };
}

function updateExportStatus() {
  const sub = el('export-status-sub');
  if (!sub) return;
  const snap = buildExportSnapshot();
  if (!snap.ready) {
    sub.classList.remove('ready');
    sub.textContent = 'Run a city search or map prediction above to unlock full CSV & PDF reports';
    return;
  }
  sub.classList.add('ready');
  const genTxt = snap.sim ? `${snap.sim.totSolar.toFixed(1)} kWh/day` : `${snap.dailyPoaKwh} kWh/m² POA`;
  const savTxt = snap.sim ? ` · Est. ${snap.currencySym}${snap.sim.monthlySaving.toLocaleString()}/mo saved` : '';
  sub.textContent = `✓ Ready to export: ${snap.place} · ${snap.kwp} kWp · ${genTxt}${savTxt}`;
}

/* ── Export CSV (Structured Excel-Ready Report) ──────────── */
function exportCSV() {
  const snap = buildExportSnapshot();
  if (!snap.ready) {
    showStatusNotice('📍 Please search a city or select a location on the map first to export results.', 'warn');
    el('city-input')?.focus();
    return;
  }

  const lines = [];
  const pushRow = (arr) => lines.push(arr.map(csvCell).join(','));

  pushRow(['SOLARNET PRO — SOLAR RADIATION & ROOFTOP PV TECHNICAL REPORT']);
  pushRow(['Generated On', snap.generatedAt, 'Weather Data Source', snap.weatherSource]);
  pushRow(['Location / Site', snap.place, 'Coordinates (Lat, Lon)', `${snap.lat}, ${snap.lon}`]);
  pushRow(['Panel Orientation', `Tilt ${snap.tilt}° / Azimuth ${snap.azimuth}°`, 'Peak Irradiance', `${snap.peakWm2} W/m²`]);
  pushRow(['24h Tilted Solar Energy', `${snap.dailyPoaKwh} kWh/m²`, 'Optimal Peak Window', snap.bestWindow]);

  if (snap.instantEns !== '—') {
    pushRow(['Instant ML Ensemble', `${snap.instantEns} W/m² (RF: ${snap.instantRf} / XGB: ${snap.instantXgb})`, 'Site Suitability', `${snap.suitScore}/100 (${snap.suitLabel})`]);
  }

  if (snap.sim) {
    const s = snap.sim;
    const co2Tons = (s.totSolar * 365 * 0.82 / 1000).toFixed(1);
    pushRow([]);
    pushRow(['ROOFTOP PV SYSTEM & FINANCIAL SUMMARY']);
    pushRow(['System Capacity', `${s.kwp.toFixed(1)} kWp (${sysConfig.panelCount} x ${sysConfig.panelWatt}W)`, 'Inverter AC / Losses', `${s.inverterKw} kW AC / ${sysConfig.systemLoss}% BOS`]);
    pushRow(['Battery Storage (ESS)', `${sysConfig.batteryKwh} kWh`, 'Roof Area / Weight', `${s.areaM2} m² / ${s.weightKg} kg`]);
    pushRow(['Daily Solar Generation', `${s.totSolar.toFixed(1)} kWh/day`, 'Monthly Generation', `${Math.round(s.totSolar * 30.4)} kWh/mo`]);
    pushRow(['Daily Home Demand', `${s.totLoad.toFixed(1)} kWh/day`, 'Solar Self-Sufficiency', `${s.selfSuffPct}%`]);
    pushRow(['Grid Export / Import', `+${s.totExp.toFixed(1)} / -${s.totImp.toFixed(1)} kWh/day`, 'Estimated Monthly Savings', `${snap.currencySym}${s.monthlySaving.toLocaleString()}`]);
    pushRow(['Simple Payback Period', `${s.paybackYears} years`, 'Annual ROI / LCOE', `${s.roiPct}%/yr · ${snap.currencySym}${s.lcoe.toFixed(2)}/kWh`]);
    pushRow(['Annual CO2 Avoided', `${co2Tons} tons/year`, 'Electricity Tariff', `${snap.currencySym}${sysConfig.importTariff}/kWh`]);
  }

  lines.push('');
  pushRow(['24-HOUR FORECAST & ENERGY BALANCE SCHEDULE']);
  const headers = [
    'Hour', 'Tilted Panel POA (W/m²)', 'Horizontal GHI (W/m²)', 'Random Forest (W/m²)',
    'XGBoost (W/m²)', 'NASA Reference (W/m²)', 'Temp (°F)', 'Humidity (%)',
    'Wind Speed (mph)', 'Wind Dir (°)', 'Pressure (inHg)'
  ];
  if (snap.sim) {
    headers.push(
      'Solar Output (kW AC)', 'Home Demand (kW)', 'Direct Self-Use (kW)',
      'Battery Charge (kW)', 'Battery Discharge (kW)', 'Grid Export (kW)',
      'Grid Import (kW)', 'Battery SoC (%)'
    );
  }
  pushRow(headers);

  let sumPoaKwh = 0, sumGhiKwh = 0;
  for (let i = 0; i < snap.times.length; i++) {
    sumPoaKwh += Number(snap.poa[i] || 0) / 1000;
    sumGhiKwh += Number(snap.ghi[i] || 0) / 1000;
    const row = [
      snap.times[i] ?? '', snap.poa[i] ?? '', snap.ghi[i] ?? '', snap.rf[i] ?? '',
      snap.xgb[i] ?? '', snap.nasa[i] ?? '', snap.wx[i]?.temp_f ?? '',
      snap.wx[i]?.humidity ?? '', snap.wx[i]?.wind_mph ?? '',
      snap.wx[i]?.wind_dir ?? '', snap.wx[i]?.pressure_in ?? ''
    ];
    if (snap.sim) {
      const s = snap.sim;
      row.push(
        s.solarKw[i] ?? '', s.loadKw[i] ?? '', s.directKw[i] ?? '',
        s.battChgKw[i] ?? '', s.battDisKw[i] ?? '', s.gridExportKw[i] ?? '',
        s.gridImportKw[i] ?? '', s.battSoc[i] ?? ''
      );
    }
    pushRow(row);
  }

  const totalRow = [
    'DAILY TOTALS / PEAK', `${sumPoaKwh.toFixed(2)} kWh/m²`, `${sumGhiKwh.toFixed(2)} kWh/m²`,
    `Peak ${snap.peakWm2} W/m²`, '', '', '', '', '', '', ''
  ];
  if (snap.sim) {
    const s = snap.sim;
    totalRow.push(
      `${s.totSolar.toFixed(2)} kWh`, `${s.totLoad.toFixed(2)} kWh`,
      `${(s.solarKw.reduce((a, b, idx) => a + Number(s.directKw[idx] || 0), 0)).toFixed(2)} kWh`,
      `${(s.battChgKw.reduce((a, b) => a + Number(b || 0), 0)).toFixed(2)} kWh`,
      `${(s.battDisKw.reduce((a, b) => a + Number(b || 0), 0)).toFixed(2)} kWh`,
      `${s.totExp.toFixed(2)} kWh`, `${s.totImp.toFixed(2)} kWh`, '—'
    );
  }
  pushRow(totalRow);

  const safeSlug = snap.place.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'Location';
  const filename = `SolarNet_Pro_${safeSlug}_${snap.dateIso}.csv`;
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
  showStatusNotice(`📥 Exported CSV report: ${filename}`, 'success');
}

/* ── Technical Report Preview & Print / PDF ──────────────── */
function printReport() {
  const snap = buildExportSnapshot();
  if (!snap.ready) {
    showStatusNotice('📍 Please search a city or select a location on the map first to generate the Technical Report.', 'warn');
    el('city-input')?.focus();
    return;
  }

  const body = el('report-sheet-body');
  const modal = el('report-modal');
  if (!body || !modal) { window.print(); return; }

  const s = snap.sim;
  const co2Tons = s ? (s.totSolar * 365 * 0.82 / 1000).toFixed(1) : '—';
  const monthlyGen = s ? Math.round(s.totSolar * 30.4).toLocaleString() : '—';

  const tableRows = snap.times.map((t, i) => {
    const poaVal = Number(snap.poa[i] || 0);
    const isPeak = poaVal >= snap.peakWm2 * 0.85 && snap.peakWm2 > 0;
    const tempTxt = snap.wx[i]?.temp_f != null ? `${snap.wx[i].temp_f}°F` : '—';
    const humTxt  = snap.wx[i]?.humidity != null ? `${snap.wx[i].humidity}%` : '—';
    const simCols = s ? `
      <td>${Number(s.solarKw[i] ?? 0).toFixed(2)}</td>
      <td>${Number(s.loadKw[i] ?? 0).toFixed(2)}</td>
      <td>${Number(s.gridExportKw[i] ?? 0).toFixed(2)}</td>
      <td>${Number(s.gridImportKw[i] ?? 0).toFixed(2)}</td>
      <td>${s.battSoc[i] ?? 0}%</td>` : '';
    return `<tr class="${isPeak ? 'rs-peak-row' : ''}">
      <td>${escapeHtml(t)}</td>
      <td>${Math.round(poaVal)}</td>
      <td>${Math.round(Number(snap.ghi[i] || 0))}</td>
      <td>${tempTxt}</td>
      <td>${humTxt}</td>
      ${simCols}
    </tr>`;
  }).join('');

  body.innerHTML = `
    <div class="rs-header">
      <div>
        <div class="rs-brand">Solar<span>Net</span> Pro — Technical PV Report</div>
        <div class="rs-subtitle">Site Assessment, AI Irradiance Forecast &amp; Rooftop Sizing Proposal</div>
      </div>
      <div class="rs-meta">
        <div><strong>Site:</strong> ${escapeHtml(snap.place)}</div>
        <div><strong>Coordinates:</strong> ${escapeHtml(snap.lat)}°, ${escapeHtml(snap.lon)}°</div>
        <div><strong>Generated:</strong> ${escapeHtml(snap.generatedAt)}</div>
        <div><strong>Source:</strong> ${escapeHtml(snap.weatherSource)}</div>
      </div>
    </div>

    <div class="rs-kpi-grid">
      <div class="rs-kpi"><div class="rs-kpi-lbl">System Capacity</div><div class="rs-kpi-val gold">${snap.kwp} kWp</div></div>
      <div class="rs-kpi"><div class="rs-kpi-lbl">Peak Irradiance</div><div class="rs-kpi-val">${snap.peakWm2} W/m²</div></div>
      <div class="rs-kpi"><div class="rs-kpi-lbl">Daily Generation</div><div class="rs-kpi-val cyan">${s ? s.totSolar.toFixed(1) + ' kWh' : snap.dailyPoaKwh + ' kWh/m²'}</div></div>
      <div class="rs-kpi"><div class="rs-kpi-lbl">Monthly Savings</div><div class="rs-kpi-val green">${s ? snap.currencySym + s.monthlySaving.toLocaleString() : '—'}</div></div>
      <div class="rs-kpi"><div class="rs-kpi-lbl">Payback Period</div><div class="rs-kpi-val">${s ? (s.paybackYears >= 99 ? 'N/A' : s.paybackYears + ' yrs') : '—'}</div></div>
      <div class="rs-kpi"><div class="rs-kpi-lbl">Annual CO₂ Offset</div><div class="rs-kpi-val green">${co2Tons !== '—' ? co2Tons + ' tons' : '—'}</div></div>
    </div>

    <div class="rs-two-col">
      <div class="rs-box">
        <div class="rs-box-title">Meteorology &amp; AI Irradiance Summary</div>
        <div class="rs-kv"><span>Panel Orientation</span><strong>Tilt ${escapeHtml(snap.tilt)}° · Azimuth ${escapeHtml(snap.azimuth)}°</strong></div>
        <div class="rs-kv"><span>Daily Tilted POA Energy</span><strong>${snap.dailyPoaKwh} kWh/m²</strong></div>
        <div class="rs-kv"><span>Optimal Peak Window</span><strong>${escapeHtml(snap.bestWindow)}</strong></div>
        <div class="rs-kv"><span>Instant ML Ensemble</span><strong>${snap.instantEns !== '—' ? escapeHtml(snap.instantEns) + ' W/m² (Suitability: ' + escapeHtml(snap.suitScore) + '/100)' : 'Click Predict for live reading'}</strong></div>
        <div class="rs-kv"><span>Weather Snapshot</span><strong>${escapeHtml(snap.tempF)}°F · ${escapeHtml(snap.humidity)}% RH · ${escapeHtml(snap.windSpeed)} mph</strong></div>
      </div>

      <div class="rs-box">
        <div class="rs-box-title">Rooftop Array &amp; Financial ROI</div>
        <div class="rs-kv"><span>Module Configuration</span><strong>${sysConfig.panelCount} × ${sysConfig.panelWatt}W (${sysConfig.systemLoss}% BOS loss)</strong></div>
        <div class="rs-kv"><span>Inverter AC / Battery ESS</span><strong>${s ? s.inverterKw + ' kW AC' : '—'} · ${sysConfig.batteryKwh} kWh ESS</strong></div>
        <div class="rs-kv"><span>Roof Footprint / Dead Load</span><strong>${s ? s.areaM2 + ' m² · ' + s.weightKg + ' kg' : '—'}</strong></div>
        <div class="rs-kv"><span>Monthly Output / Coverage</span><strong>${monthlyGen} kWh/mo · ${s ? s.selfSuffPct + '% self-use' : '—'}</strong></div>
        <div class="rs-kv"><span>Net Cost / Annual ROI / LCOE</span><strong>${snap.currencySym}${Math.round(sysConfig.systemCost).toLocaleString()} · ${s ? s.roiPct + '%/yr · ' + snap.currencySym + s.lcoe.toFixed(2) + '/kWh' : '—'}</strong></div>
      </div>
    </div>

    <div class="rs-table-title">24-Hour Solar Production &amp; Energy Balance Schedule</div>
    <div class="rs-table-wrap">
      <table class="rs-table">
        <thead>
          <tr>
            <th>Hour</th>
            <th>POA (W/m²)</th>
            <th>GHI (W/m²)</th>
            <th>Temp</th>
            <th>Humidity</th>
            ${s ? '<th>Solar (kW)</th><th>Load (kW)</th><th>Export (kW)</th><th>Import (kW)</th><th>Batt SoC</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${tableRows}
          <tr class="rs-total-row">
            <td>DAILY SUMMARY</td>
            <td>${snap.dailyPoaKwh} kWh/m²</td>
            <td>Peak ${snap.peakWm2}</td>
            <td>—</td>
            <td>—</td>
            ${s ? `<td>${s.totSolar.toFixed(1)} kWh</td><td>${s.totLoad.toFixed(1)} kWh</td><td>${s.totExp.toFixed(1)} kWh</td><td>${s.totImp.toFixed(1)} kWh</td><td>—</td>` : ''}
          </tr>
        </tbody>
      </table>
    </div>
    <div class="rs-foot-note">SolarNet Pro · Random Forest + XGBoost + pvlib Solar Geometry Engine · Highlights denote peak solar generation hours</div>
  `;

  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeReportModal() {
  const modal = el('report-modal');
  if (modal) modal.classList.add('hidden');
  document.body.style.overflow = '';
  document.body.classList.remove('printing-report');
}

function triggerSystemPrint() {
  document.body.classList.add('printing-report');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-report'), 1200);
}

window.addEventListener('afterprint', () => {
  document.body.classList.remove('printing-report');
});

/* ── Auto-Refresh Engine (2m, 5m, 10m, Off) ───────────────── */

let autoRefreshTimer       = null;
let autoRefreshCountdown   = 300; // 300s = 5 min default
let autoRefreshIntervalSec = 300;

function initAutoRefresh() {
  const sel = el('auto-refresh-select');
  const val = sel ? parseInt(sel.value, 10) : 5;
  setAutoRefreshInterval(val);
}

function onAutoRefreshChange(valStr) {
  const minutes = parseInt(valStr, 10);
  setAutoRefreshInterval(minutes);
  const statusMsg = minutes > 0 ? `Auto-refresh set to ${minutes} min` : 'Auto-refresh disabled';
  showStatusNotice(`🔄 ${statusMsg}`, 'success');
}

function setAutoRefreshInterval(minutes) {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  
  const box = el('ar-control-box');
  const dot = el('ar-pulse-dot');
  const cd  = el('ar-countdown');
  
  if (minutes <= 0) {
    autoRefreshIntervalSec = 0;
    autoRefreshCountdown = 0;
    if (box) box.classList.remove('active');
    if (dot) dot.classList.add('off');
    if (cd) {
      cd.textContent = 'OFF';
      cd.classList.add('off');
    }
    return;
  }
  
  autoRefreshIntervalSec = minutes * 60;
  autoRefreshCountdown = autoRefreshIntervalSec;
  if (box) box.classList.add('active');
  if (dot) dot.classList.remove('off');
  if (cd) cd.classList.remove('off');
  updateCountdownDisplay();
  
  autoRefreshTimer = setInterval(() => {
    autoRefreshCountdown--;
    if (autoRefreshCountdown <= 0) {
      triggerImmediateRefresh(true);
      autoRefreshCountdown = autoRefreshIntervalSec;
    }
    updateCountdownDisplay();
  }, 1000);
}

function updateCountdownDisplay() {
  const cd = el('ar-countdown');
  if (!cd || autoRefreshIntervalSec <= 0) return;
  const m = Math.floor(autoRefreshCountdown / 60);
  const s = autoRefreshCountdown % 60;
  cd.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function triggerImmediateRefresh(isAuto = false) {
  const btn = document.querySelector('.ar-trigger-btn');
  if (btn) btn.style.transform = 'rotate(180deg)';
  
  try {
    const c = el('city-input')?.value.trim();
    const latStr = el('lat')?.value?.trim();
    const lonStr = el('lon')?.value?.trim();
    if (c) {
      await fetchCity();
    } else if (latStr && lonStr) {
      await refreshChart();
    }
    if (typeof updateSimpleUsageSimulation === 'function') {
      updateSimpleUsageSimulation();
    }
    if (isAuto) {
      showStatusNotice('🔄 Refresh completed', 'success');
    } else {
      showStatusNotice('↻ Refresh completed', 'success');
      // Reset countdown to full interval if running
      if (autoRefreshIntervalSec > 0) {
        autoRefreshCountdown = autoRefreshIntervalSec;
        updateCountdownDisplay();
      }
    }
  } catch (err) {
    console.error('Auto refresh error:', err);
  } finally {
    if (btn) {
      setTimeout(() => { btn.style.transform = ''; }, 300);
    }
  }
}

/* ═════════════════════════════════════════════════════════════════
   SolarNet Pro — Real-World Solar Installation & Sizing Engine
   ═════════════════════════════════════════════════════════════════ */

let usageChart = null;
let systemCostManual = false;
let simDebounceTimer = null;

const CURRENCY_META = {
  INR: { sym: '₹', defTariff: 8.0,  exportRatio: 0.45, costPerKwp: 45000, battPerKwh: 14000 },
  USD: { sym: '$', defTariff: 0.18, exportRatio: 0.55, costPerKwp: 1400,  battPerKwh: 380 },
  EUR: { sym: '€', defTariff: 0.28, exportRatio: 0.45, costPerKwp: 1250,  battPerKwh: 350 },
  GBP: { sym: '£', defTariff: 0.26, exportRatio: 0.45, costPerKwp: 1150,  battPerKwh: 320 }
};

const sysConfig = {
  panelCount:    10,
  panelWatt:     400,
  panelTech:     'mono',
  panelEff:      0.20,
  tilt:          14,
  azimuth:       180,
  systemLoss:    14,
  batteryKwh:    0,
  dailyLoadKwh:  16.0,
  currency:      'INR',
  importTariff:  8.0,
  systemCost:    180000,
  lastSimResult: null
};

function estimateSystemCost(kwp, battKwh, currency) {
  const meta = CURRENCY_META[currency] || CURRENCY_META.INR;
  return Math.round(kwp * meta.costPerKwp + battKwh * meta.battPerKwh);
}

function onSimplePanelCountChange(val) {
  const count = parseInt(val, 10);
  if (Number.isFinite(count)) sysConfig.panelCount = count;
  updateSimpleUsageSimulation();
}

function onSimpleLoadChange(val) {
  const loadKwh = parseFloat(val);
  if (Number.isFinite(loadKwh)) sysConfig.dailyLoadKwh = loadKwh;
  if (el('val-daily-load')) el('val-daily-load').textContent = sysConfig.dailyLoadKwh.toFixed(1) + ' kWh / Day';
  updateSimpleUsageSimulation();
}

function onSystemCostManualChange() {
  systemCostManual = true;
  const v = parseFloat(el('cfg_system_cost')?.value);
  if (Number.isFinite(v) && v >= 100) sysConfig.systemCost = v;
  updateSimpleUsageSimulation();
}

function onCurrencySelectChange(curr) {
  const meta = CURRENCY_META[curr] || CURRENCY_META.INR;
  sysConfig.currency = curr;
  sysConfig.importTariff = meta.defTariff;
  if (el('cfg_import_tariff')) el('cfg_import_tariff').value = meta.defTariff;
  systemCostManual = false;
  updateSimpleUsageSimulation();
}

function onRealWorldConfigChange() {
  const watt = parseFloat(el('cfg_panel_watt')?.value);
  if (Number.isFinite(watt)) {
    sysConfig.panelWatt = watt;
    sysConfig.panelTech = watt >= 550 ? 'bifacial' : 'mono';
    sysConfig.panelEff  = watt >= 550 ? 0.218 : (watt >= 450 ? 0.215 : 0.20);
    if (el('panel_efficiency_pct')) el('panel_efficiency_pct').value = (sysConfig.panelEff * 100).toFixed(1);
  }
  const loss = parseFloat(el('cfg_system_loss')?.value);
  if (Number.isFinite(loss)) sysConfig.systemLoss = Math.max(0, Math.min(35, loss));
  const batt = parseFloat(el('cfg_battery_kwh')?.value);
  if (Number.isFinite(batt)) sysConfig.batteryKwh = Math.max(0, batt);
  const tariff = parseFloat(el('cfg_import_tariff')?.value);
  if (Number.isFinite(tariff) && tariff >= 0) sysConfig.importTariff = tariff;
  updateSimpleUsageSimulation();
}

function computeLocalHourlySimulation(poaList, times) {
  const kwp = (sysConfig.panelCount * sysConfig.panelWatt) / 1000.0;
  const inverterKw = Math.max(1.0, +(kwp / 1.18).toFixed(2));
  const isBifacial = sysConfig.panelTech === 'bifacial';
  const bifacialGain = isBifacial ? 0.12 : 0.0;
  const derate = (1.0 - sysConfig.systemLoss / 100.0) * (1.0 + bifacialGain);

  const battEnabled = sysConfig.batteryKwh > 0;
  const battDod = 0.90;
  const battEff = 0.94;
  const rtEff = Math.sqrt(battEff);
  const usableBatt = battEnabled ? sysConfig.batteryKwh * battDod : 0;
  let storedBatt = usableBatt * 0.40;

  const resWeights = [0.02, 0.02, 0.02, 0.02, 0.025, 0.035, 0.055, 0.07, 0.065, 0.045, 0.035, 0.03, 0.035, 0.03, 0.03, 0.035, 0.045, 0.065, 0.085, 0.09, 0.08, 0.06, 0.04, 0.025];
  const wSum = resWeights.reduce((a, b) => a + b, 0) || 1;
  const weights = resWeights.map(w => w / wSum);

  const solarKw = [], loadKw = [], directKw = [], battChgKw = [], battDisKw = [], gridExportKw = [], gridImportKw = [], battSoc = [];
  let totSolar = 0, totLoad = 0, totDirect = 0, totChg = 0, totDis = 0, totExp = 0, totImp = 0;

  for (let h = 0; h < 24; h++) {
    const poa = Number(poaList[h] || 0);
    const sKw = +Math.max(0, Math.min(inverterKw, kwp * (poa / 1000.0) * derate)).toFixed(3);
    const lKw = +(sysConfig.dailyLoadKwh * weights[h]).toFixed(3);

    let dKw = 0, cKw = 0, disKw = 0, expKw = 0, impKw = 0;
    if (sKw >= lKw) {
      dKw = lKw;
      const surplus = sKw - lKw;
      if (battEnabled && usableBatt > 0) {
        const room = (usableBatt - storedBatt) / rtEff;
        cKw = Math.max(0, Math.min(surplus, 3.0, room));
        storedBatt += cKw * rtEff;
        expKw = Math.max(0, surplus - cKw);
      } else {
        expKw = surplus;
      }
    } else {
      dKw = sKw;
      const deficit = lKw - sKw;
      if (battEnabled && usableBatt > 0 && storedBatt > 0.01) {
        const give = storedBatt * rtEff;
        disKw = Math.max(0, Math.min(deficit, 3.0, give));
        storedBatt -= disKw / rtEff;
        impKw = Math.max(0, deficit - disKw);
      } else {
        impKw = deficit;
      }
    }
    storedBatt = Math.max(0, Math.min(usableBatt, storedBatt));
    const soc = battEnabled && sysConfig.batteryKwh > 0 ? Math.round((storedBatt / sysConfig.batteryKwh) * 100) : 0;

    solarKw.push(+sKw.toFixed(2));
    loadKw.push(+lKw.toFixed(2));
    directKw.push(+dKw.toFixed(2));
    battChgKw.push(+cKw.toFixed(2));
    battDisKw.push(+disKw.toFixed(2));
    gridExportKw.push(+expKw.toFixed(2));
    gridImportKw.push(+impKw.toFixed(2));
    battSoc.push(soc);

    totSolar += sKw; totLoad += lKw; totDirect += dKw; totChg += cKw; totDis += disKw; totExp += expKw; totImp += impKw;
  }

  const meta = CURRENCY_META[sysConfig.currency] || CURRENCY_META.INR;
  const exportTariff = +(sysConfig.importTariff * meta.exportRatio).toFixed(2);
  const netCapex = Math.max(100, sysConfig.systemCost);
  const dailyCostNoSolar = totLoad * sysConfig.importTariff;
  const dailyCostWithSolar = (totImp * sysConfig.importTariff) - (totExp * exportTariff);
  const dailySaving = Math.max(0, dailyCostNoSolar - dailyCostWithSolar);
  const monthlySaving = Math.round(dailySaving * 30.4);
  const annualSaving = Math.round(dailySaving * 365);
  const paybackYears = annualSaving > 0 ? +(netCapex / annualSaving).toFixed(1) : 99;
  const roiPct = netCapex > 0 ? +((annualSaving / netCapex) * 100).toFixed(1) : 0;

  let lifetimeKwh = 0;
  for (let y = 1; y <= 25; y++) lifetimeKwh += totSolar * 365 * Math.pow(1 - 0.005, y - 1);
  const battRep = battEnabled ? sysConfig.batteryKwh * meta.battPerKwh * 0.70 : 0;
  const totalLifetimeCost = netCapex + (netCapex * 0.015 * 25) + battRep;
  const lcoe = lifetimeKwh > 0 ? +(totalLifetimeCost / lifetimeKwh).toFixed(2) : 0;

  const selfConsumed = totDirect + totDis;
  const selfSuffPct = Math.min(100, Math.max(0, Math.round((selfConsumed / (totLoad || 1)) * 100)));
  const selfConsPct = totSolar > 0 ? Math.min(100, Math.max(0, Math.round((selfConsumed / totSolar) * 100))) : 0;

  return {
    times, poaList, solarKw, loadKw, directKw, battChgKw, battDisKw, gridExportKw, gridImportKw, battSoc,
    kwp: +kwp.toFixed(2),
    inverterKw: +inverterKw.toFixed(1),
    totSolar: +totSolar.toFixed(2),
    totLoad: +totLoad.toFixed(2),
    totExp: +totExp.toFixed(2),
    totImp: +totImp.toFixed(2),
    selfSuffPct, selfConsPct,
    monthlySaving, annualSaving, paybackYears, roiPct, lcoe,
    areaM2: +(sysConfig.panelCount * 2.1 * 1.15).toFixed(1),
    weightKg: Math.round(sysConfig.panelCount * 23.5 + 40),
  };
}

function renderSimulationUI(sim, poaSunHours) {
  const meta = CURRENCY_META[sysConfig.currency] || CURRENCY_META.INR;
  const sym = meta.sym;

  if (el('val-panel-count')) el('val-panel-count').textContent = `${sysConfig.panelCount} Panels`;
  if (el('lbl-panel-spec')) {
    const techTxt = sysConfig.panelWatt >= 550 ? 'BIFACIAL' : (sysConfig.panelWatt >= 450 ? 'N-TYPE' : 'MONO-PERC');
    el('lbl-panel-spec').textContent = `SOLAR PANELS (${sysConfig.panelWatt}W ${techTxt})`;
  }
  if (el('val-daily-load')) el('val-daily-load').textContent = `${sysConfig.dailyLoadKwh.toFixed(1)} kWh / Day`;

  if (el('spec-total-kwp'))   el('spec-total-kwp').textContent   = `${sim.kwp.toFixed(1)} kWp`;
  if (el('spec-daily-kwh'))   el('spec-daily-kwh').textContent   = `${sim.totSolar.toFixed(1)} kWh`;
  if (el('spec-monthly-kwh')) el('spec-monthly-kwh').textContent = `${Math.round(sim.totSolar * 30.4)} kWh`;

  const areaFt2 = Math.round(sim.areaM2 * 10.764);
  if (el('spec-roof-area')) {
    el('spec-roof-area').textContent = `${sim.areaM2} m²`;
    el('spec-roof-area').title = `${sim.areaM2} m² (${areaFt2} sq ft)`;
  }
  if (el('spec-array-weight')) el('spec-array-weight').textContent = `${sim.weightKg} kg`;
  if (el('spec-inverter-kw'))  el('spec-inverter-kw').textContent  = `${sim.inverterKw} kW`;
  if (el('spec-sun-hrs'))      el('spec-sun-hrs').textContent      = `${poaSunHours.toFixed(2)} h/d`;

  const netEffPct = Math.round((100 - sysConfig.systemLoss) * (sysConfig.panelTech === 'bifacial' ? 1.12 : 1.0));
  if (el('spec-formula-note')) {
    const bifNote = sysConfig.panelTech === 'bifacial' ? ' (incl. +12% bifacial gain)' : ` (${sysConfig.systemLoss}% BOS losses)`;
    el('spec-formula-note').innerHTML =
      `<strong style="color:#F8FAFC">Real-World Formula:</strong> ${sim.kwp.toFixed(1)} kWp × ${poaSunHours.toFixed(2)} kWh/m² AI Tilted POA × ${netEffPct}% Net Efficiency${bifNote} ≈ <span style="color:#38BDF8;font-weight:700">${sim.totSolar.toFixed(1)} kWh/day</span> (clipped at ${sim.inverterKw} kW AC inverter).`;
  }

  // Coverage & Grid Balance
  const netBalance = +(sim.totSolar - sim.totLoad).toFixed(1);
  if (el('lbl-solar-cov')) el('lbl-solar-cov').textContent = sysConfig.batteryKwh > 0 ? 'SOLAR + BATTERY' : 'DAYTIME SELF-USE';
  if (el('kpi-solar-cov')) el('kpi-solar-cov').textContent = `${sim.selfSuffPct}%`;
  if (el('kpi-net-export')) {
    el('kpi-net-export').textContent = `${netBalance >= 0 ? '+' : ''}${netBalance} kWh`;
    el('kpi-net-export').style.color = netBalance >= 0 ? '#38BDF8' : '#F59E0B';
  }
  if (el('kpi-monthly-savings')) el('kpi-monthly-savings').textContent = `${sym}${sim.monthlySaving.toLocaleString()}`;
  if (el('kpi-self-cons-pct'))   el('kpi-self-cons-pct').textContent   = `${sim.selfConsPct}%`;
  if (el('kpi-payback'))         el('kpi-payback').textContent         = sim.paybackYears >= 99 ? 'N/A' : `${sim.paybackYears} yrs`;
  if (el('kpi-lcoe'))            el('kpi-lcoe').textContent            = `${sym}${sim.lcoe.toFixed(2)}/kWh`;
  if (el('kpi-annual-roi'))      el('kpi-annual-roi').textContent      = `${sim.roiPct}%/yr`;

  const co2Tons = +(sim.totSolar * 365 * 0.82 / 1000).toFixed(1);
  if (el('ams-yield-val')) el('ams-yield-val').textContent = `${poaSunHours.toFixed(1)} kWh/m²`;
  if (el('ams-co2-val'))   el('ams-co2-val').textContent   = `${co2Tons} tons`;

  const summaryBox = el('savings-summary-box');
  if (summaryBox) {
    summaryBox.style.background = 'rgba(16,185,129,0.08)';
    summaryBox.style.borderLeftColor = '#10B981';
    const grossPct = sim.totLoad > 0 ? Math.round((sim.totSolar / sim.totLoad) * 100) : 0;
    const covExplain = sysConfig.batteryKwh > 0
      ? `With <strong>${sysConfig.batteryKwh} kWh</strong> battery storage, solar+battery covers <strong>${sim.selfSuffPct}%</strong> of your 24h <strong>${sim.totLoad.toFixed(1)} kWh/day</strong> demand`
      : `Solar generates <strong>${grossPct}%</strong> of daily demand, directly powering <strong>${sim.selfSuffPct}%</strong> during daytime hours (add a battery to cover evening loads)`;
    const gridText = netBalance >= 0
      ? `Net surplus <strong>+${netBalance} kWh/day</strong> (${sim.totExp.toFixed(1)} kWh exported via Net Metering)`
      : `Remaining <strong>${sim.totImp.toFixed(1)} kWh/day</strong> drawn from the grid`;
    summaryBox.innerHTML =
      `Your <strong>${sim.kwp.toFixed(1)} kWp</strong> array produces <strong>${sim.totSolar.toFixed(1)} kWh/day</strong>. ${covExplain}. ${gridText}, saving ~<strong style="color:#FDE047">${sym}${sim.monthlySaving.toLocaleString()}/month</strong> (payback ~<strong>${sim.paybackYears} yrs</strong>) and avoiding <strong>~${co2Tons} tons of CO₂/year</strong>.`;
  }

  sysConfig.lastSimResult = sim;
  renderSimpleUsageChart(sim.times, sim.solarKw, sim.loadKw, sim.battSoc, sysConfig.batteryKwh > 0);
  updateExportStatus();
}

function initDefaultUsageChart() {
  const labels = ['12 AM','2 AM','4 AM','6 AM','8 AM','10 AM','12 PM','2 PM','4 PM','6 PM','8 PM','10 PM'];
  renderSimpleUsageChart(labels, [], [], [], false);
}

function renderStaticSpecsOnly() {
  const kwp = +((sysConfig.panelCount * sysConfig.panelWatt) / 1000.0).toFixed(2);
  const inverterKw = Math.max(1.0, +(kwp / 1.18).toFixed(1));
  const areaM2 = +(sysConfig.panelCount * 2.1 * 1.15).toFixed(1);
  const areaFt2 = Math.round(areaM2 * 10.764);
  const weightKg = Math.round(sysConfig.panelCount * 23.5 + 40);

  if (el('val-panel-count')) el('val-panel-count').textContent = `${sysConfig.panelCount} Panels`;
  if (el('lbl-panel-spec')) {
    const techTxt = sysConfig.panelWatt >= 550 ? 'BIFACIAL' : (sysConfig.panelWatt >= 450 ? 'N-TYPE' : 'MONO-PERC');
    el('lbl-panel-spec').textContent = `SOLAR PANELS (${sysConfig.panelWatt}W ${techTxt})`;
  }
  if (el('val-daily-load')) el('val-daily-load').textContent = `${sysConfig.dailyLoadKwh.toFixed(1)} kWh / Day`;
  if (el('spec-total-kwp')) el('spec-total-kwp').textContent = `${kwp.toFixed(1)} kWp`;
  if (el('spec-roof-area')) {
    el('spec-roof-area').textContent = `${areaM2} m²`;
    el('spec-roof-area').title = `${areaM2} m² (${areaFt2} sq ft)`;
  }
  if (el('spec-array-weight')) el('spec-array-weight').textContent = `${weightKg} kg`;
  if (el('spec-inverter-kw'))  el('spec-inverter-kw').textContent  = `${inverterKw} kW`;
  if (el('spec-formula-note')) {
    el('spec-formula-note').innerHTML =
      `<strong style="color:#F8FAFC">Select a city above</strong> or click on the map below to calculate location-specific daily &amp; monthly solar generation for your <span style="color:#FBBF24;font-weight:700">${kwp.toFixed(1)} kWp</span> array.`;
  }
  initDefaultUsageChart();
  updateExportStatus();
}

function updateSimpleUsageSimulation() {
  // Read live inputs cleanly
  const countVal = parseInt(el('cfg_panel_count')?.value, 10);
  if (Number.isFinite(countVal)) sysConfig.panelCount = countVal;
  const loadVal = parseFloat(el('cfg_daily_load')?.value);
  if (Number.isFinite(loadVal)) sysConfig.dailyLoadKwh = loadVal;

  const kwp = (sysConfig.panelCount * sysConfig.panelWatt) / 1000.0;
  if (!systemCostManual) {
    sysConfig.systemCost = estimateSystemCost(kwp, sysConfig.batteryKwh, sysConfig.currency);
    if (el('cfg_system_cost')) el('cfg_system_cost').value = sysConfig.systemCost;
  }

  // Only simulate location-specific generation & ROI once a city/map location has been selected
  const poaList = window.lastForecastData?.poa_ensemble_predictions;
  const times   = window.lastForecastData?.times;
  if (!Array.isArray(poaList) || poaList.length !== 24) {
    renderStaticSpecsOnly();
    return;
  }
  const poaSunHours = poaList.reduce((a, b) => a + Number(b || 0), 0) / 1000.0;

  // Render immediately with local physics mirror for zero-latency slider responsiveness
  const localSim = computeLocalHourlySimulation(poaList, times);
  renderSimulationUI(localSim, poaSunHours);

  // Sync with backend /api/system-simulation (debounced) for authoritative verification
  clearTimeout(simDebounceTimer);
  simDebounceTimer = setTimeout(async () => {
    try {
      const meta = CURRENCY_META[sysConfig.currency] || CURRENCY_META.INR;
      const res = await fetchJ('/api/system-simulation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          panel_count: sysConfig.panelCount,
          panel_watt: sysConfig.panelWatt,
          efficiency: sysConfig.panelEff,
          panel_tech: sysConfig.panelTech,
          system_loss_pct: sysConfig.systemLoss,
          battery_enabled: sysConfig.batteryKwh > 0,
          battery_kwh: sysConfig.batteryKwh,
          daily_load_kwh: sysConfig.dailyLoadKwh,
          load_profile: 'residential',
          tariff: sysConfig.importTariff,
          grid_export_tariff: +(sysConfig.importTariff * meta.exportRatio).toFixed(2),
          system_cost: sysConfig.systemCost,
          subsidy_amount: 0,
          currency: sysConfig.currency,
          poa_hourly: poaList,
        }),
      }, 8000);
      if (res && Array.isArray(res.hourly) && res.hourly.length === 24) {
        const backendSim = {
          times,
          poaList,
          solarKw:      res.hourly.map(r => r.solar_kw),
          loadKw:       res.hourly.map(r => r.load_kw),
          directKw:     res.hourly.map(r => r.direct_kw),
          battChgKw:    res.hourly.map(r => r.batt_chg_kw),
          battDisKw:    res.hourly.map(r => r.batt_dis_kw),
          gridExportKw: res.hourly.map(r => r.grid_export_kw),
          gridImportKw: res.hourly.map(r => r.grid_import_kw),
          battSoc:      res.hourly.map(r => r.batt_soc_pct),
          kwp:          res.total_kwp,
          inverterKw:   res.inverter_ac_kw,
          totSolar:     res.daily_solar_kwh,
          totLoad:      res.daily_load_kwh,
          totExp:       res.daily_grid_export_kwh,
          totImp:       res.daily_grid_import_kwh,
          selfSuffPct:  Math.round(res.self_sufficiency_pct),
          selfConsPct:  Math.round(res.self_consumption_pct),
          monthlySaving: Math.round(res.monthly_saving),
          annualSaving:  Math.round(res.annual_saving),
          paybackYears:  res.payback_years,
          roiPct:        res.roi_pct,
          lcoe:          res.lcoe,
          areaM2:        res.area_sqm,
          weightKg:      res.weight_kg,
        };
        renderSimulationUI(backendSim, poaSunHours);
      }
    } catch (e) { /* keep instant local physics result when offline */ }
  }, 220);
}

function renderSimpleUsageChart(labels, solarGen, homeLoad, battSoc = [], showBatt = false) {
  const ctx = el('usage-balance-chart');
  if (!ctx) return;
  if (usageChart) { usageChart.destroy(); usageChart = null; }

  const datasets = [
    {
      label: 'Solar Generation (kW AC)',
      data: solarGen,
      borderColor: '#F59E0B',
      backgroundColor: 'rgba(245,158,11,0.20)',
      borderWidth: 2.5,
      tension: 0.35,
      fill: true,
      yAxisID: 'y'
    },
    {
      label: 'Household Demand (kW)',
      data: homeLoad,
      borderColor: '#38BDF8',
      backgroundColor: 'rgba(56,189,248,0.08)',
      borderWidth: 2,
      borderDash: [5, 4],
      tension: 0.35,
      fill: true,
      yAxisID: 'y'
    }
  ];

  if (showBatt && battSoc?.length) {
    datasets.push({
      label: 'Battery SoC (%)',
      data: battSoc,
      borderColor: '#A78BFA',
      backgroundColor: 'transparent',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.35,
      yAxisID: 'y1'
    });
  }

  const isMob = window.innerWidth <= 640;

  const scales = {
    x: {
      ticks: { color: '#64748B', font: { family: 'Space Mono', size: isMob ? 8 : 9 }, autoSkip: true, maxTicksLimit: isMob ? 6 : 8 },
      grid:  { color: 'rgba(255,255,255,0.04)' }
    },
    y: {
      beginAtZero: true,
      title: { display: true, text: 'Power (kW)', color: '#94A3B8', font: { family: 'Space Mono', size: isMob ? 8 : 9 } },
      ticks: { color: '#64748B', font: { family: 'Space Mono', size: isMob ? 8 : 9 } },
      grid:  { color: 'rgba(255,255,255,0.05)' }
    }
  };

  if (showBatt && battSoc?.length) {
    scales.y1 = {
      beginAtZero: true,
      max: 100,
      position: 'right',
      title: { display: true, text: 'Battery SoC %', color: '#A78BFA', font: { family: 'Space Mono', size: isMob ? 8 : 9 } },
      ticks: { color: '#A78BFA', font: { family: 'Space Mono', size: isMob ? 8 : 9 } },
      grid:  { drawOnChartArea: false }
    };
  }

  usageChart = new Chart(ctx.getContext('2d'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          labels: { color: '#94A3B8', font: { family: 'Space Mono', size: isMob ? 9 : 10 }, boxWidth: isMob ? 12 : 18, padding: isMob ? 8 : 14 }
        },
        tooltip: {
          backgroundColor: '#0C1322',
          borderColor: 'rgba(255,255,255,0.15)',
          borderWidth: 1,
          titleFont: { family: 'Space Mono', size: 11 },
          bodyFont: { family: 'Space Mono', size: 10 }
        }
      },
      scales
    }
  });
}

/* ── Navigation Scroll Spy ─────────────────────────────────── */
function initNavScrollSpy() {
  const sections = [
    { id: 'home', link: document.querySelector('.nav-link[href="#home"]') },
    { id: 'prediction-section', link: document.querySelector('.nav-link[href="#prediction-section"]') },
    { id: 'forecast-section', link: document.querySelector('.nav-link[href="#forecast-section"]') },
    { id: 'models-section', link: document.querySelector('.nav-link[href="#models-section"]') },
    { id: 'analytics-section', link: document.querySelector('.nav-link[href="#analytics-section"]') },
    { id: 'about-section', link: document.querySelector('.nav-link[href="#about-section"]') }
  ];

  window.addEventListener('scroll', () => {
    let current = 'home';
    const scrollPos = window.scrollY + 200;
    for (const sec of sections) {
      const elem = el(sec.id);
      if (elem && elem.offsetTop <= scrollPos) {
        current = sec.id;
      }
    }
    sections.forEach(s => {
      if (s.link) {
        if (s.id === current) s.link.classList.add('active');
        else s.link.classList.remove('active');
      }
    });
  }, { passive: true });
}

/* ── Mobile Navigation Toggle ──────────────────────────────── */
function toggleMobileNav() {
  const nav = el('top-nav');
  const btn = el('mobile-nav-toggle');
  const hdr = document.querySelector('header');
  if (!nav) return;
  const isOpen = nav.classList.toggle('nav-open');
  if (btn) {
    btn.classList.toggle('active', isOpen);
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }
  if (hdr) hdr.classList.toggle('menu-active', isOpen);
}

function closeMobileNav() {
  const nav = el('top-nav');
  const btn = el('mobile-nav-toggle');
  const hdr = document.querySelector('header');
  if (nav) nav.classList.remove('nav-open');
  if (btn) {
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  }
  if (hdr) hdr.classList.remove('menu-active');
}

document.addEventListener('click', (e) => {
  const hdr = document.querySelector('header');
  if (hdr && !hdr.contains(e.target)) {
    closeMobileNav();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMobileNav();
    closeReportModal();
  }
});

/* ── Atmospheric Theme Toggle ──────────────────────────────── */
let isAtmosphericLight = false;
function toggleTheme() {
  isAtmosphericLight = !isAtmosphericLight;
  const btn = el('theme-toggle-btn');
  if (btn) btn.textContent = isAtmosphericLight ? '🌙' : '☀️';
  if (isAtmosphericLight) {
    document.body.classList.add('theme-light-mode');
    showStatusNotice('☀️ Atmospheric Dawn Lighting mode active', 'info');
  } else {
    document.body.classList.remove('theme-light-mode');
    showStatusNotice('🌙 Deep Obsidian Night mode active', 'info');
  }
}

/* ── Init ────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  initDefaultChart();
  loadMetrics();
  initMap();
  initMapSearch();
  initNavScrollSpy();
  initCityAutocomplete();

  // Keep location-based forecast & savings empty until the user chooses a city or map point
  renderStaticSpecsOnly();

  // Initialize auto-refresh engine (defaults to 5 min ON)
  initAutoRefresh();
});
