/* Precipitation radar, drawn on a minimal Web Mercator map.
 *
 * Imagery comes from ECCC's MSC GeoMet WMS (geo.weather.gc.ca), the same
 * North American 1 km radar composite the WeatherCAN app shows. GeoMet sends
 * CORS headers and needs no key.
 *
 * There's no map library here on purpose: the app is dependency-free and a
 * radar view only needs pan, zoom and a frame slider. Base map is a tile grid
 * of <img>; the radar itself is a single WMS image sized to the viewport,
 * which avoids tiling the WMS and keeps it to one request per layer per frame.
 */

import { state, set } from './store.js';
import { hasWebGL2, createFlowRenderer, loadLegendPalette } from './flow.js';
import { createWindLayer, fetchWindGrid } from './wind.js';
import { fetchAurora, auroraCached, sampleOvation, auroraColour } from './aurora.js';

const GEOMET = 'https://geo.weather.gc.ca/geomet';
const RAIN = 'RADAR_1KM_RRAI';
const SNOW = 'RADAR_1KM_RSNO';

/* ── overlay layers ───────────────────────────────────
 * Precipitation is the only one that animates: it is a 1 km radar composite
 * published every six minutes. Smoke and wind are model output on an hourly
 * step, so a loop of the last hour would show almost nothing moving — they
 * render as a single current field instead, with playback disabled.
 *
 * On smoke specifically: firesmoke.ca (BlueSky Canada) has no public map
 * service — every path returns the site's HTML — so there is nothing to
 * consume directly. RAQDPS.SFC_PM2.5 is ECCC's own modelled surface PM2.5,
 * the same quantity firesmoke.ca maps, on the same GeoMet service as the radar.
 */
export const LAYERS = {
  precip: {
    label: 'Precipitation',
    wms: [RAIN, SNOW],
    legend: RAIN,
    legendTitle: 'Rain',
    unit: 'mm/h',
    animated: true,
    /* Drawn with discrete legend ramps, so smooth motion can read each scan
       back as precipitation levels and build its in-betweens from those. */
    ramps: [RAIN, SNOW],
    icon: '<svg viewBox="0 0 24 24"><path d="M12 2.7s6 6.9 6 11a6 6 0 0 1-12 0c0-4.1 6-11 6-11z"/></svg>',
  },
  smoke: {
    label: 'Smoke',
    wms: ['RAQDPS.SFC_PM2.5'],
    /* Of ECCC's discrete PM2.5 ramps this is the one that reads like
       firesmoke.ca: pale cyan at trace levels through blue, yellow, orange and
       red to near-black at the top, with its detail concentrated in the low
       range where smoke actually matters. The others are either a single-hue
       dark red wash or a purple-heavy 0–500 scale that leaves ordinary smoke
       events almost invisible. firesmoke.ca's own palette could not be used
       directly — the site publishes no data service and no colour table. */
    /* ECCC's own discrete ramp: pale cyan at trace levels through blue, yellow
       and orange to red, with its resolution concentrated in the low range
       where smoke actually matters. The CWFIS brown was tried here and pulled
       back out — a single-hue earth tone over terrain and satellite base maps
       is nearly indistinguishable from the ground beneath it, whereas the
       blue-to-red ramp separates cleanly from every base map on offer. */
    style: 'PM2.5_0to100ugm3_Dis',
    legend: 'RAQDPS.SFC_PM2.5',
    legendTitle: 'Surface PM2.5',
    unit: 'µg/m³',
    animated: true,
    timeMode: 'future',        // a forecast loop, like firesmoke.ca's
    frames: 12,
    /* Softened, unlike the radar. This is a ~10km model grid drawn with a
       discrete ramp, so it arrives with both coarse cells and hard colour
       steps baked into the image — blur is recovering the smooth field the
       banding was drawn from, not hiding detail. Radar is 1km observed data
       where the same treatment destroyed real structure. */
    soft: 7,
    /* Smoke covers whole regions rather than the scattered cells radar draws,
       so at radar's opacity it reads as a sheet laid over the map. Kept light
       enough that roads and place names stay legible through the thick of it. */
    opacity: 0.38,
    icon: '<svg viewBox="0 0 24 24"><path d="M4 15h13a3 3 0 1 0-2.6-4.5A4.5 4.5 0 0 0 6 11.2 2 2 0 0 0 4 15zm1.5 3h10a1 1 0 0 1 0 2h-10a1 1 0 0 1 0-2zm3 3h8a1 1 0 0 1 0 2h-8a1 1 0 0 1 0-2z"/></svg>',
  },
};

/* Wind sits outside LAYERS on purpose. It is not an alternative to seeing rain
   or smoke — it is the thing that explains where they are going, so it belongs
   on top of them rather than instead of them. Its button cycles three ways.
   Drawn as moving particles (see js/wind.js) because GeoMet styles wind only as
   arrows and barbs, which is a static picture of a moving thing. */
export const WIND_MODES = ['off', 'particles', 'full'];
export const WIND_ICON =
  '<svg viewBox="0 0 24 24"><path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5h-2A4.5 4.5 0 1 1 14 10H3zm0 4h16a2.5 2.5 0 1 1-2.5 2.5h-2A4.5 4.5 0 1 0 19 10H3zm0 5h8a2 2 0 1 1-2 2H7a4 4 0 1 0 4-4H3z"/></svg>';
/* Motion interpolation toggle: a scan with a trailing path, on when the
   frames between the scans are being estimated. */
export const SMOOTH_ICON =
  '<svg viewBox="0 0 24 24"><path d="M4 17c3-6 5-6 8 0s5 6 8 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="20" cy="17" r="2.2"/><path d="M4 7h4M10 7h3M15 7h2" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".55"/></svg>';

/* A tiny name curved around the bottom inside edge of a round overlay button,
   because three of the four icons mean nothing on first sight. The arc runs
   left to right through the bottom on the button's own radius, so the letters
   stand with their tops toward the centre. Long names get a smaller size so
   they stay on the lower half rather than climbing the sides. */
export function ringLabel(id, text) {
  const size = text.length > 8 ? 4.7 : 5.6;
  return `<svg class="rd-ring" viewBox="0 0 48 48" aria-hidden="true">` +
    `<defs><path id="rd-ring-${id}" d="M4.6 24a19.4 19.4 0 0 0 38.8 0"/></defs>` +
    `<text font-size="${size}"><textPath href="#rd-ring-${id}" startOffset="50%" ` +
    `text-anchor="middle">${text}</textPath></text></svg>`;
}

/* Aurora, like wind, rides on top of whichever data layer is showing: it is
   NOAA's 30–90 minute OVATION forecast, painted from the global grid. */
export const AURORA_ICON =
  '<svg viewBox="0 0 24 24"><path d="M3 19c1.6-6.5 3.2-9.5 5.2-9.5s2.4 5.2 3.8 5.2 2.6-9.7 5.2-9.7c1.7 0 3 3 3.8 5.6l-1.9.6c-.7-2.2-1.4-4.2-1.9-4.2-1.3 0-2 9.7-5.2 9.7S9.6 11.5 8.2 11.5c-.9 0-2.2 2.6-3.3 8z"/></svg>';

export const windLabel = (m) =>
  m === 'particles' ? 'Wind on' : m === 'full' ? 'Wind + speed shading' : 'Wind off';

export const currentLayer = () => LAYERS[state.radarLayer] ?? LAYERS.precip;

const A = 20037508.342789244;          // half the Mercator world, in metres
const TILE = 256;
const MIN_Z = 3, MAX_Z = 11;

/* Nine scans is ~54 minutes of history. Twelve pushed the open-to-ready time to
   roughly nine seconds, since every extra frame costs two WMS renders. */
const FRAMES = 9;

/* The fastest precipitation plausibly travels — a fast squall line or a
   jet-driven snow band. Smooth motion never moves echo further than this
   between two scans, whatever the view's zoom. */
const MAX_STORM_KMH = 130;

/* The composite covers North America; hide the feature elsewhere. */
export const radarAvailable = (lat, lon) =>
  lat >= 22 && lat <= 84 && lon >= -172 && lon <= -48;

/* ── projection ───────────────────────────────────── */
const lonToWorld = (lon, z) => ((lon + 180) / 360) * TILE * 2 ** z;
const latToWorld = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
};
const worldToLon = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const worldToLat = (y, z) => {
  const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};
/* world pixel → Mercator metres (what the WMS bbox wants) */
const worldToMercX = (x, z) => (x / (TILE * 2 ** z)) * 2 * A - A;
const worldToMercY = (y, z) => A - (y / (TILE * 2 ** z)) * 2 * A;

/* ── WMS urls ─────────────────────────────────────── */
/* The radar composite is 1 km data, so asking for it at CSS-pixel size throws
   away detail on a retina screen and the result looks blocky. Render at the
   device pixel ratio (capped) and let the browser scale it back down. */
export const RES_SCALE = () => Math.min(2, Math.max(1, window.devicePixelRatio || 1));

function wmsUrl(layer, bbox, w, h, time, scale = 1, style = null) {
  const p = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetMap',
    layers: layer, crs: 'EPSG:3857',
    bbox: bbox.join(','),
    width: Math.min(2048, Math.round(w * scale)),
    height: Math.min(2048, Math.round(h * scale)),
    format: 'image/png', transparent: 'true',
  });
  if (time) p.set('time', time);
  if (style) p.set('styles', style);
  return `${GEOMET}?${p}`;
}

export const legendUrl = (layer = RAIN, style = null) =>
  `${GEOMET}?service=WMS&version=1.3.0&request=GetLegendGraphic&layer=${layer}` +
  `&format=image/png&sld_version=1.1.0${style ? `&style=${encodeURIComponent(style)}` : ''}`;

/* Legend ramps, fetched once per session. Kept even if one fails, as null,
   so smooth motion degrades to blending colours rather than not drawing. */
const rampCache = new Map();
function legendRamps(layer) {
  if (!layer.ramps) return Promise.resolve(null);
  return Promise.all(layer.ramps.map((name) => {
    if (!rampCache.has(name)) {
      rampCache.set(name, loadLegendPalette(legendUrl(name)).catch((e) => {
        rampCache.delete(name);                 // try again next time
        console.warn('legend palette unavailable', name, e);
        return null;
      }));
    }
    return rampCache.get(name);
  }));
}

/* ── base maps ────────────────────────────────────────
   Government of Canada map services from Natural Resources Canada (the same
   GeoGratis WMS endpoints TilePack uses), under the Open Government Licence –
   Canada, which allows commercial use with attribution. They are WMS, so each
   256 px map tile is asked for as a Web Mercator bbox, at the device pixel
   ratio so roads stay crisp on a retina screen. They cover Canada only; outside
   it the map shows the plain background. Satellite has no national Government
   of Canada equivalent, so it uses EOX's 2016 Sentinel-2 cloudless mosaic,
   which is CC BY 4.0 (any use, with credit). */
const OGL = '<a href="https://open.canada.ca/en/open-government-licence-canada" target="_blank" rel="noopener">Open Government Licence – Canada</a>';
const NRCAN = `Map © Natural Resources Canada · ${OGL}`;

function nrcanWms(base, layers, version, transparent = false) {
  return (x, y, z) => {
    const span = (2 * A) / 2 ** z;
    const minX = -A + x * span, maxY = A - y * span;
    const px = Math.round(TILE * RES_SCALE());
    const p = new URLSearchParams({
      SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: version,
      LAYERS: layers, STYLES: '', FORMAT: 'image/png',
      TRANSPARENT: transparent ? 'TRUE' : 'FALSE',
      WIDTH: px, HEIGHT: px,
      [version === '1.3.0' ? 'CRS' : 'SRS']: 'EPSG:3857',
      BBOX: [minX, maxY - span, minX + span, maxY].map((v) => v.toFixed(2)).join(','),
    });
    return `${base}?${p}`;
  };
}

const CBMT = nrcanWms('https://maps.geogratis.gc.ca/wms/CBMT', 'CBMT', '1.1.1');
/* CanVec is NRCan's most detailed topo (wells, cutlines, trails), but the
   server only draws it from about zoom 9 in; further out it would be blank, so
   those zooms borrow the Canada Base Map. */
const CANVEC_FROM = 9;
const CANVEC = nrcanWms('https://maps.geogratis.gc.ca/wms/canvec_en', 'canvec', '1.3.0');

/* Keys are kept from the old Esri/CARTO set so a saved choice still resolves. */
export const BASEMAPS = {
  terrain: {
    label: 'Base map',
    url: CBMT,
    max: 16,
    attrib: NRCAN,
    dark: false,
  },
  streets: {
    label: 'Topo',
    url: nrcanWms('https://maps.geogratis.gc.ca/wms/toporama_en', 'WMS-Toporama', '1.1.1'),
    max: 17,
    attrib: NRCAN,
    dark: false,
  },
  canvec: {
    label: 'CanVec',
    url: (x, y, z) => (z >= CANVEC_FROM ? CANVEC : CBMT)(x, y, z),
    max: 17,
    attrib: NRCAN,
    dark: false,
  },
  satellite: {
    label: 'Satellite',
    url: (x, y, z) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
    max: 15,
    attrib: 'Imagery: <a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2016 by EOX</a> (CC BY 4.0), contains modified Copernicus Sentinel data 2016',
    dark: true,
  },
  light: {
    label: 'Relief',
    url: nrcanWms('https://maps.geogratis.gc.ca/wms/elevation_en', 'cdem.color-shaded-relief', '1.3.0'),
    max: 14,
    attrib: NRCAN,
    dark: false,
  },
  dark: {
    label: 'Dark',
    url: CBMT,
    max: 16,
    attrib: `${NRCAN} (colours inverted)`,
    dark: true,
    filter: 'invert(1) hue-rotate(180deg) grayscale(.6) brightness(.9)',
  },
};

export const currentBasemap = () => BASEMAPS[state.mapTheme] ?? BASEMAPS.terrain;

export const baseTileUrl = (x, y, z, map = currentBasemap()) => map.url(x, y, z);

/* Whether the active base map is dark, so overlays can pick a readable tint. */
export const mapIsDark = () => currentBasemap().dark;

/* Everything needed to draw a non-interactive w×h map centred on a point:
   the base tiles with their offsets, plus radar images for that exact bbox.
   Used by the card preview, which shares this projection so the overlay lines
   up with the tiles without a map engine. */
export function staticMapSpec(lat, lon, w, h, z = 6) {
  const cx = lonToWorld(lon, z), cy = latToWorld(lat, z);
  const left = cx - w / 2, top = cy - h / 2;
  const n = 2 ** z;
  const map = currentBasemap();

  const tiles = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + w) / TILE); x++) {
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + h) / TILE); y++) {
      if (y < 0 || y >= n) continue;
      tiles.push({
        url: baseTileUrl(((x % n) + n) % n, y, z, map),
        left: x * TILE - left,
        top: y * TILE - top,
      });
    }
  }

  const bbox = [
    worldToMercX(left, z), worldToMercY(top + h, z),
    worldToMercX(left + w, z), worldToMercY(top, z),
  ];
  return { tiles, filter: map.filter ?? '', rain: wmsUrl(RAIN, bbox, w, h), snow: wmsUrl(SNOW, bbox, w, h) };
}

/* ── frame times ──────────────────────────────────── */
/* GeoMet advertises the run as "start/end/PT6M" on the time dimension. */
export async function fetchFrameTimes(limit = 12, layerName = RAIN, mode = 'past') {
  const url = `${GEOMET}?service=WMS&version=1.3.0&request=GetCapabilities&LAYERS=${layerName}`;
  const xml = new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/xml');
  const dim = [...xml.getElementsByTagNameNS('*', 'Dimension')]
    .find((d) => d.getAttribute('name') === 'time');
  if (!dim) throw new Error('Radar time dimension unavailable');

  const [startS, endS, stepS] = dim.textContent.trim().split('/');
  const start = new Date(startS), end = new Date(endS);

  /* Parse hours as well as minutes. Radar advertises PT6M, but the air-quality
     model advertises PT1H — and a minutes-only parser silently fell back to six
     minutes, so the smoke layer was requested twelve times inside one model
     hour. GeoMet answers those with empty tiles, which reads as a broken layer
     rather than a malformed query. */
  const step = stepS || 'PT6M';
  const hours = Number(/PT(\d+)H/.exec(step)?.[1] ?? 0);
  const mins = Number(/T?(?:\d+H)?(\d+)M/.exec(step)?.[1] ?? 0);
  const stepMin = (hours * 60 + mins) || 6;

  const times = [];
  for (let t = start.getTime(); t <= end.getTime(); t += stepMin * 60000) times.push(new Date(t));

  /* Radar is a record of what has happened, so it ends at the newest scan.
     The air-quality model runs days ahead, and the useful loop there is the one
     firesmoke.ca shows — where the smoke is going, starting from now. */
  if (mode === 'future') {
    const from = Date.now() - 3600e3;
    const ahead = times.filter((t) => t.getTime() >= from);
    return (ahead.length ? ahead : times).slice(0, limit);
  }
  return times.slice(-limit);
}

/* ── the map ──────────────────────────────────────── */
export function createRadar(host, { lat, lon, tz, focus = null }) {
  /* Always open on precipitation. The layer choice persists while the panel is
     up so switching back and forth is cheap, but carrying it across sessions
     meant a glance at smoke last week decided what you saw when you opened the
     radar to check for rain. Precipitation is what the panel is for. */
  if (state.radarLayer !== 'precip') set('radarLayer', 'precip');

  /* Opened from the aurora card: show the forecast, zoomed out far enough to
     see the oval rather than the few towns around you. */
  if (focus === 'aurora') set('auroraMap', 'on');
  let z = focus === 'aurora' ? 4 : 7;
  let cx = lonToWorld(lon, z), cy = latToWorld(lat, z);   // centre, world px
  let W = 0, H = 0;
  let frames = [], idx = 0, playing = false, timer = null, loadedFor = null, ready = false;
  let raf = null;
  /* Once you've been told the sky is clear, being told again on every pan is
     just something in the way while you hunt for weather elsewhere. */
  let emptyDismissed = false;
  let windLayer = null, windLoading = false, windKey = null;

  /* Images are the default renderer because they are the ones that reliably
     work: the same mechanism drives the card, which renders correctly on
     hardware where the WebGL path draws a blank canvas with no error to catch.
     Motion interpolation is switchable live from the panel — see setRenderer —
     because the point of a raw scan next to a smoothed one is telling real
     movement from invented movement. */
  let useFlow = false;
  let glDead = false;                    // context lost: WebGL is off for the session
  const glCanvas = document.createElement('canvas');
  glCanvas.className = 'rd-gl';
  let flowR = null;

  /* Build the GL renderer on first use rather than up front, so opening the
     radar in standard mode costs nothing and switching later still works. */
  function ensureFlow() {
    if (flowR) return true;
    if (glDead || !hasWebGL2()) return false;
    try {
      flowR = createFlowRenderer(glCanvas);
      flowR?.setStrength(1);
    } catch (e) { console.warn('WebGL2 radar unavailable', e); flowR = null; }
    return !!flowR;
  }

  host.innerHTML = `
    <div class="rd-map" id="rd-map">
      <div class="rd-tiles rd-back"><div class="rd-back-in"></div></div>
      <div class="rd-tiles rd-front"></div>
      <div class="rd-frames"></div>
      <canvas class="rd-aurora" id="rd-aurora" hidden></canvas>
      <!-- wind rides above the data overlay and outlives its reloads -->
      <canvas class="rd-wind-speed" id="rd-wind-speed" hidden></canvas>
      <canvas class="rd-wind" id="rd-wind" hidden></canvas>
      <div class="rd-pin" title="Your location"></div>
      <div class="rd-empty rd-fail" id="rd-fail" hidden>
        <b id="rd-fail-title">Layer unavailable</b>
        <span id="rd-fail-text"></span>
        <button class="rd-empty-x" data-rd="dismiss-fail">Got it</button>
      </div>
      <div class="rd-empty" id="rd-empty" hidden>
        <b>Little or no precipitation in view</b>
        <span>The radar is working — there is simply nothing falling here right now. Zoom out to look further afield.</span>
        <button class="rd-empty-x" data-rd="dismiss-empty">Got it</button>
      </div>
    </div>
    <div class="rd-top">
      <button class="icon-btn" data-rd="close" aria-label="Close radar">
        <svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
      </button>
      <div class="rd-title"><b>Radar</b></div>
    </div>
    <div class="rd-layers" id="rd-layers">
      ${Object.entries(LAYERS).map(([k, l]) =>
        `<button class="rd-layer${k === state.radarLayer ? ' on' : ''}" data-layer="${k}"
           aria-label="${l.label}" title="${l.label}">${l.icon}${ringLabel(k, l.label.toUpperCase())}</button>`).join('')}
      <button class="rd-layer rd-windbtn" id="rd-windbtn" data-rd="wind"
        aria-label="Wind overlay">${WIND_ICON}${ringLabel('wind', 'WIND')}<i class="rd-winddot"></i></button>
      <button class="rd-layer rd-aurorabtn" id="rd-aurorabtn" data-rd="aurora"
        aria-label="Aurora forecast">${AURORA_ICON}${ringLabel('aurora', 'AURORA')}</button>
      <button class="rd-layer rd-smoothbtn" id="rd-smoothbtn" data-rd="smooth"
        aria-label="Smooth motion">${SMOOTH_ICON}${ringLabel('smooth', 'SMOOTH')}</button>
    </div>
    <div class="rd-bottom">
      <!-- zoom rides on top of the bottom panel, just over the scan time -->
      <div class="rd-zoom">
        <button data-rd="in" aria-label="Zoom in">+</button>
        <button data-rd="out" aria-label="Zoom out">&minus;</button>
      </div>
      <div class="rd-loading" id="rd-loading" hidden>
        <span class="rd-loadtext">Loading radar…</span>
        <span class="rd-loadbar"><i class="rd-loadfill"></i></span>
      </div>
      <!-- the scan time sits over the slider, where your eye is while it plays -->
      <div class="rd-stamp" id="rd-stamp">Loading…</div>
      <div class="rd-controls">
        <button class="rd-play" data-rd="play" aria-label="Play animation">
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
        </button>
        <input class="rd-slider" id="rd-slider" type="range" min="0" max="0" value="0" step="1" aria-label="Radar time">
        <button class="rd-legendbtn" data-rd="legend" aria-label="Show legend">mm/h</button>
      </div>
      <div class="rd-maps" id="rd-maps">
        ${Object.entries(BASEMAPS).map(([k, m]) =>
          `<button class="rd-map-pill${k === state.mapTheme ? ' on' : ''}" data-map="${k}">${m.label}</button>`).join('')}
      </div>
      <p class="rd-attrib" id="rd-attrib"></p>
    </div>
    <div class="rd-legendbox" id="rd-legendbox" data-rd="close-legend" hidden>
      <div class="rd-legendhead">Rain<span>mm/h</span></div>
      <img alt="Precipitation rate legend" src="${legendUrl()}">
      <div class="rd-legendramp" id="rd-legendramp" hidden></div>
      <div class="rd-legendhint">Tap to close</div>
    </div>`;

  const map = host.querySelector('#rd-map');
  const tileLayer = host.querySelector('.rd-front');
  /* The government maps are drawn by a WMS server on request, so a new zoom
     level takes a second or two to arrive. Until it does, the tiles we already
     have stay underneath, stretched to the new zoom, instead of the map going
     blank. `back` maps the backdrop's own pixels to the current zoom's world
     pixels: world = o + s * own. */
  const backLayer = host.querySelector('.rd-back-in');
  const back = { s: 1, ox: 0, oy: 0 };
  const tileDone = (el) => el.complete || el.dataset.failed;
  function placeBack(left, top) {
    backLayer.style.transform =
      `translate(${back.ox - left}px, ${back.oy - top}px) scale(${back.s})`;
  }
  function clearBack() { backLayer.innerHTML = ''; back.s = 1; back.ox = back.oy = 0; }
  /* Called with f = 2^(new zoom − old zoom) just before the zoom changes. */
  function keepBack(f) {
    const tiles = [...tileLayer.children];
    const ready = tiles.filter((el) => el.complete && el.naturalWidth);
    if (tiles.length && ready.length >= tiles.length / 2) {
      // enough of the old view loaded: it becomes the new backdrop
      backLayer.innerHTML = '';
      for (const el of ready) {
        const [, tx, ty] = el.dataset.key.split('/').map(Number);
        el.style.transform = `translate(${tx * TILE}px, ${ty * TILE}px)`;
        backLayer.appendChild(el);
      }
      back.s = f; back.ox = back.oy = 0;
    } else {
      // zooming again before the last zoom arrived: keep the older backdrop
      back.s *= f; back.ox *= f; back.oy *= f;
    }
  }
  function tileSettled() {
    if ([...tileLayer.children].every(tileDone)) clearBack();
  }
  const frameLayer = host.querySelector('.rd-frames');
  const stamp = host.querySelector('#rd-stamp');
  const slider = host.querySelector('#rd-slider');
  const playBtn = host.querySelector('.rd-play');

  /* Drop the image frames but leave the GL canvas alone. Several failure
     paths used to wipe the frame layer with innerHTML = '', which also took
     the WebGL canvas with it — and nothing put it back, so one failed smoke
     load left smooth motion permanently blank for the rest of the session. */
  const clearFrames = () => { for (const g of frameLayer.querySelectorAll('.rd-frame')) g.remove(); };

  /* Optional stage-by-stage narration as toasts, for chasing bugs on a phone
     with no console. Off unless Settings turns it on. */
  const dbg = (msg) => { if (state.radarDebug === 'on') say(`[radar] ${msg}`); };

  /* A phone has no console. When the renderer quietly changes its mind the
     only way to know is to be told, so anything that used to be a console
     warning also surfaces as a toast. */
  const say = (msg) => host.dispatchEvent(new CustomEvent('radar-toast', { bubbles: true, detail: msg }));

  /* A lost context leaves a permanently blank canvas. iOS reclaims GPU
     resources aggressively when memory is tight, so treat it as a signal to
     stop using WebGL for the rest of the session rather than retry into the
     same wall. */
  glCanvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.warn('WebGL context lost; reverting radar to images');
    say('Graphics context was lost — showing standard frames');
    glDead = true;
    setRenderer('images', { quiet: true });
  });

  /* Switch between the raw scans and motion-interpolated playback, live. The
     frame layer is rebuilt from scratch either way: the image path owns a
     stack of <div class="rd-frame">, the GL path owns one canvas, and each
     assumes it is the only thing in there. */
  function setRenderer(mode, { quiet = false } = {}) {
    const wantFlow = mode === 'flow';
    if (wantFlow && !ensureFlow()) {
      if (!quiet) say(glDead
        ? 'Smooth motion is off for this session — the graphics context was lost'
        : 'Smooth motion needs WebGL2, which this browser did not provide');
      mode = 'images';
    }
    if (state.radarRender !== mode) set('radarRender', mode);
    const on = mode === 'flow';
    paintSmoothButton(on);
    if (on === useFlow && (on ? frameLayer.contains(glCanvas) : true)) return;

    stop();
    useFlow = on;
    ready = false;
    frameLayer.innerHTML = '';
    if (on) frameLayer.appendChild(glCanvas);
    loadedFor = null;
    drawFrames();
  }

  function paintSmoothButton(on) {
    const b = host.querySelector('#rd-smoothbtn');
    if (!b) return;
    b.classList.toggle('on', on);
    b.setAttribute('aria-label', on ? 'Smooth motion on' : 'Smooth motion off');
    b.title = on ? 'Smooth motion on — tap for raw scans' : 'Raw scans — tap for smooth motion';
  }

  /* ── base tiles ── */
  function drawTiles() {
    const left = cx - W / 2, top = cy - H / 2;
    const n = 2 ** z;
    const map = currentBasemap();
    const x0 = Math.floor(left / TILE), x1 = Math.floor((left + W) / TILE);
    const y0 = Math.floor(top / TILE), y1 = Math.floor((top + H) / TILE);

    const want = new Map();
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= n) continue;
        const wx = ((x % n) + n) % n;                 // wrap around the globe
        want.set(`${z}/${x}/${y}`, { x, y, wx });
      }
    }

    for (const el of [...tileLayer.children]) {
      if (!want.has(el.dataset.key)) el.remove(); else want.delete(el.dataset.key);
    }
    for (const [key, t] of want) {
      const img = new Image();
      img.className = 'rd-tile';
      img.dataset.key = key;
      img.loading = 'eager';
      img.onload = () => { img.classList.add('in'); tileSettled(); };
      img.onerror = () => { img.dataset.failed = '1'; tileSettled(); };
      img.src = baseTileUrl(t.wx, t.y, z, map);
      if (map.filter) img.style.filter = map.filter;
      img.style.transform = `translate(${t.x * TILE - left}px, ${t.y * TILE - top}px)`;
      tileLayer.appendChild(img);
    }
    // reposition survivors (needed after a pan)
    for (const el of tileLayer.children) {
      const [, tx, ty] = el.dataset.key.split('/').map(Number);
      el.style.transform = `translate(${tx * TILE - left}px, ${ty * TILE - top}px)`;
    }
    placeBack(left, top);
  }

  /* The visible extent in degrees, for services that speak lat/lon. */
  const currentBounds = () => {
    const left = cx - W / 2, top = cy - H / 2;
    return {
      west: worldToLon(left, z), east: worldToLon(left + W, z),
      north: worldToLat(top, z), south: worldToLat(top + H, z),
    };
  };

  const currentBbox = () => {
    const left = cx - W / 2, top = cy - H / 2;
    return [
      worldToMercX(left, z), worldToMercY(top + H, z),
      worldToMercX(left + W, z), worldToMercY(top, z),
    ];
  };

  /* ── radar frames ── */
  function frameKey() { return `${z}|${Math.round(cx)}|${Math.round(cy)}|${Math.round(W)}x${Math.round(H)}`; }

  /* Fetch one time step's rain and snow layers and merge them into a single
     canvas. Going through fetch + createImageBitmap (rather than an <img>)
     keeps the result CORS-clean so WebGL can sample it — GeoMet sends
     Access-Control-Allow-Origin: *. */
  async function loadComposite(layer, bbox, iso, scale) {
    /* Whatever the overlay is made of — rain and snow for radar, one PM2.5
       field for smoke — fetched with that layer's own style. An earlier
       version had RAIN and SNOW hard-wired here, so smooth motion on the smoke
       layer quietly loaded radar at the smoke forecast's future timestamps,
       got nothing back, and drew a blank. */
    const bitmaps = await Promise.all(layer.wms.map(async (name) => {
      // A wide bbox makes GeoMet render a lot; without a ceiling one slow
      // layer holds up the whole run.
      const ac = new AbortController();
      const kill = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetch(wmsUrl(name, bbox, W, H, iso, scale, layer.style), { signal: ac.signal });
        if (!r.ok) return null;
        return await createImageBitmap(await r.blob());
      } catch { return null; }
      finally { clearTimeout(kill); }
    }));

    const w = Math.min(2048, Math.round(W * scale));
    const h = Math.min(2048, Math.round(H * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    // Deliberately NOT willReadFrequently: this canvas is uploaded as a WebGL
    // texture, and hinting it for CPU readback pushes it to a software surface
    // on some engines. The echo check below reads a small copy instead.
    const ctx = c.getContext('2d');
    c.loaded = bitmaps.some(Boolean);     // did anything at all arrive?
    /* Softening is baked in here for the GL path rather than applied as a CSS
       filter on the canvas. WebKit can composite a CSS-filtered WebGL canvas
       as nothing at all — no error, just an empty layer — which is what smoke
       (the only softened layer) did under smooth motion while precipitation
       drew fine. It also means motion is estimated on the smoothed field,
       which is the one you actually see. */
    if (layer.soft && 'filter' in ctx) {
      ctx.filter = `blur(${(layer.soft * scale).toFixed(1)}px) saturate(1.5) contrast(1.15)`;
    }
    for (const b of bitmaps) if (b) { ctx.drawImage(b, 0, 0, w, h); b.close?.(); }
    ctx.filter = 'none';

    /* Note whether this frame contains any echo at all. A clear sky renders
       exactly like a broken radar — blank — so the panel needs to be able to
       say which it is rather than leaving you guessing. Checked on a small
       downscale: reading back a full-resolution frame costs megabytes per
       frame and this only needs presence, not a count. */
    let pct = 100;               // unreadable: assume there is data
    try {
      const t = document.createElement('canvas');
      t.width = 64; t.height = 64;
      const tx = t.getContext('2d', { willReadFrequently: true });
      tx.drawImage(c, 0, 0, 64, 64);
      const d = tx.getImageData(0, 0, 64, 64).data;
      let hits = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 12) hits++;
      pct = (hits / 4096) * 100;
    } catch { /* keep the optimistic default */ }
    c.echoPct = pct;
    return c;
  }

  /* Legend per overlay. Precipitation uses ECCC's own graphic; the other two
     are recoloured or drawn locally, so their legends are built here to match
     what is actually on screen rather than what GeoMet would have drawn. */
  function paintLegend(l) {
    const box = host.querySelector('#rd-legendbox');
    const img = box.querySelector('img');
    const ramp = box.querySelector('#rd-legendramp');
    host.querySelector('.rd-legendhead').innerHTML = `${l.legendTitle}<span>${l.unit}</span>`;

    /* Wind shading has its own scale and can be on over either data layer, so
       the legend has to be able to show both at once rather than one or the
       other. */
    const showWind = state.windMode === 'full';
    ramp.hidden = !showWind;
    if (showWind) {
      ramp.innerHTML = `
        <div class="rd-ramp rd-ramp-wind"></div>
        <div class="rd-ramp-keys"><span>90+</span><span>45</span><span>0</span></div>
        <div class="rd-ramp-cap">Wind km/h</div>`;
    }

    if (l.legend) {
      img.hidden = false;
      img.src = legendUrl(l.legend, l.style);
      return;
    } else {
      img.hidden = true;
    }
  }

  const closeLegend = () => {
    host.querySelector('#rd-legendbox').hidden = true;
    host.querySelector('.rd-legendbtn')?.classList.remove('on');
  };

  /* Blur radius is per-layer and scaled by device pixel ratio, since the images
     are fetched at that ratio — a fixed radius would soften twice as hard on a
     1x screen as on a retina one. */
  const applySoftening = (l) => {
    frameLayer.style.setProperty('--rd-soft', l.soft ? `${(l.soft * RES_SCALE()).toFixed(1)}px` : '0px');
    frameLayer.classList.toggle('soft', !!l.soft);
  };

  /* Says which layer failed and leaves precipitation one tap away, because a
     failed smoke forecast should not strand you on a blank map. */
  function showLayerError(layer) {
    const box = host.querySelector('#rd-fail');
    if (!box) return;
    host.querySelector('#rd-fail-title').textContent = `${layer.label} unavailable`;
    host.querySelector('#rd-fail-text').textContent =
      `Environment Canada did not return the ${layer.label.toLowerCase()} forecast just now.`
      + ' It is usually brief — try again shortly, or switch back to precipitation.';
    box.hidden = false;
  }
  const hideLayerError = () => { const b = host.querySelector('#rd-fail'); if (b) b.hidden = true; };

  const setEmptyNotice = (anyEcho) => {
    host.querySelector('#rd-empty').hidden = anyEcho || emptyDismissed;
  };

  /* Is there any worthwhile echo in this view? One small request answers it,
     which is all the empty-state notice needs — the image renderer never reads
     pixels back, so there is nothing else to inspect. Returns true when there
     IS echo (i.e. the notice should stay hidden). */
  async function probeEcho(bbox) {
    const S = 96;
    try {
      const urls = [RAIN, SNOW].map((l) => `${GEOMET}?${new URLSearchParams({
        service: 'WMS', version: '1.3.0', request: 'GetMap', layers: l,
        crs: 'EPSG:3857', bbox: bbox.join(','), width: S, height: S,
        format: 'image/png', transparent: 'true',
      })}`);
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      for (const u of urls) {
        const r = await fetch(u);
        if (!r.ok) continue;
        ctx.drawImage(await createImageBitmap(await r.blob()), 0, 0, S, S);
      }
      const d = ctx.getImageData(0, 0, S, S).data;
      let hits = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 12) hits++;
      return (hits / (S * S)) * 100 > 0.3;
    } catch {
      return true;                 // unknown: don't claim the sky is empty
    }
  }

  /* Run `fn` over `items` with bounded concurrency. Fetching the twelve frames
     one after another meant twenty-four sequential WMS renders, which at a wide
     bbox is slow enough to look like a hang. */
  async function mapLimit(items, limit, fn, onDone) {
    const out = new Array(items.length);
    let next = 0, done = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const k = next++;
        if (k >= items.length) return;
        out[k] = await fn(items[k], k);
        onDone?.(++done);
      }
    }));
    return out;
  }

  /* Animation must not start until every frame has arrived, otherwise Play
     runs through blank frames that read as "no precipitation" rather than
     "not downloaded yet". */
  async function drawFrames() {
    const layer = currentLayer();
    const key = `${state.radarLayer}|${frameKey()}`;
    if (key === loadedFor || !W) return;
    if (layer.animated && !frames.length) return;
    loadedFor = key;
    const myKey = key;

    ready = false;
    if (playing) stop();
    /* Drop the old imagery the moment a reload starts. It was rendered for the
       previous extent, so once the map has moved it is showing precipitation in
       the wrong place — worse than showing nothing, because it looks current. */
    frameLayer.classList.add('reloading');

    const bbox = currentBbox();

    const total = frames.length;

    /* ── image renderer (default) ──
       Plain <img> per layer per frame, exactly what the radar card does and the
       one arrangement confirmed to render on every device tested. The previous
       version decoded each frame into a full-resolution canvas so both
       renderers could share one code path; nine of those on a tall phone is
       roughly 47MB of canvas backing store, and iOS silently blanks canvases
       once its budget is gone — no error, no warning, just an empty map after a
       loading bar that ran to 100%. Letting the browser own the decoded images
       sidesteps the whole problem. */
    if (!useFlow) {
      updateLoading(0, total, `Loading ${layer.label.toLowerCase()}`);
      frameLayer.style.setProperty('--rd-op', String(layer.opacity ?? 0.88));
      // the empty notice only means anything for radar
      const echo = layer.timeMode === 'future' ? Promise.resolve(true) : probeEcho(bbox);

      const groups = frames.map((t, i) => {
        const iso = t.toISOString().replace(/\.\d+Z$/, 'Z');
        const g = document.createElement('div');
        g.className = 'rd-frame';
        g.style.opacity = i === idx ? '1' : '0';
        for (const name of layer.wms) {
          const img = new Image();
          img.alt = '';
          img.decoding = 'async';
          img.src = wmsUrl(name, bbox, W, H, iso, RES_SCALE(), layer.style);
          g.appendChild(img);
        }
        return g;
      });

      /* Every image gets a deadline. Without one a single request that hangs —
         and GeoMet's model layers do occasionally sit there — left the layer
         never ready, so the previous layer's imagery stayed on screen with its
         own timestamp. That reads as the radar refusing to leave rather than
         as smoke failing to arrive. */
      const LOAD_MS = 15000;
      const settled = await Promise.all(groups.flatMap((g) => [...g.children].map((img) =>
        new Promise((res) => {
          if (img.complete && img.naturalWidth > 0) return res(true);
          const done = (ok) => { clearTimeout(timer); res(ok); };
          const timer = setTimeout(() => { img.src = ''; done(false); }, LOAD_MS);
          img.addEventListener('load', () => done(true), { once: true });
          img.addEventListener('error', () => done(false), { once: true });
        }))));

      if (loadedFor !== myKey) return;

      const okCount = settled.filter(Boolean).length;
      if (!okCount) {
        // nothing arrived: drop the old layer's imagery rather than implying it
        clearFrames();
        frameLayer.classList.remove('reloading');
        ready = false;
        updateLoading(1, 1);
        stamp.innerHTML = `${layer.label} <span class="rd-age">unavailable</span>`;
        showLayerError(layer);
        dbg(`${layer.label}: 0 of ${settled.length} images arrived`);
        return;
      }

      clearFrames();
      for (const g of groups) frameLayer.appendChild(g);
      dbg(`${layer.label}: ${okCount}/${settled.length} images, showing frame ${idx + 1}/${total}`);
      setEmptyNotice(await echo);
      ready = true;
      frameLayer.classList.remove('reloading');
      updateLoading(total, total);
      showFrame(idx, 0);
      return;
    }

    /* ── motion renderer ──
       Holds every frame in GPU memory at once, so the texture budget matters
       more than the last bit of sharpness. */
    const loadLabel = `Loading ${layer.label.toLowerCase()}`;
    updateLoading(0, total, loadLabel);
    const scale = Math.min(RES_SCALE(), 1100 / Math.max(W, H));
    const composites = await mapLimit(
      frames, 4,
      (t) => loadComposite(layer, bbox, t.toISOString().replace(/\.\d+Z$/, 'Z'), Math.max(1, scale)),
      (n) => updateLoading(n, total, loadLabel),
    );
    if (loadedFor !== myKey) return;            // a pan/zoom superseded this load
    dbg(`${layer.label}: ${composites.filter((c) => c.loaded).length}/${composites.length} frames fetched, `
      + `echo max ${Math.max(...composites.map((c) => c.echoPct)).toFixed(1)}%`);

    /* Same honesty as the image path: if GeoMet returned nothing for any
       frame, say the layer is unavailable rather than showing a clear sky. */
    if (!composites.some((c) => c.loaded)) {
      frameLayer.classList.remove('reloading');
      ready = false;
      updateLoading(1, 1);
      stamp.innerHTML = `${layer.label} <span class="rd-age">unavailable</span>`;
      showLayerError(layer);
      return;
    }

    /* A few stray pixels of echo are invisible at a glance, so treating "not
       exactly zero" as "there is weather here" still leaves you staring at an
       apparently broken map. Anything under a third of a percent of the view
       counts as nothing worth showing. */
    const anyEcho = composites.some((c) => c.echoPct > 0.3);
    // the empty notice is about precipitation; a clear smoke forecast is good news
    setEmptyNotice(layer.timeMode === 'future' ? true : anyEcho);

    if (useFlow && flowR) {
      try {
        updateLoading(0, 1, 'Tracking motion');
        flowR.setOpacity(layer.opacity ?? 0.9);
        const ramps = await legendRamps(layer);
        // how far echo can travel between each pair of scans, as a share of the view
        const viewM = W * 156543.03392 * Math.cos((worldToLat(cy, z) * Math.PI) / 180) / 2 ** z;
        const maxShifts = frames.slice(1).map((t, i) =>
          (MAX_STORM_KMH * 1000 * Math.max(6, (t - frames[i]) / 60000)) / 60 / viewM);
        const committed = await flowR.build(
          composites,
          (p) => updateLoading(p, 1, 'Tracking motion'),
          () => loadedFor !== myKey,
          ramps,
          maxShifts,
        );
        /* The frames now live on the GPU; the canvases they came from are
           dead weight. iOS keeps a hard budget on canvas backing store and,
           once it is spent, hands out blank canvases with no error — so every
           zoom was ~20 MB closer to a radar that silently stopped drawing.
           Zeroing the size is the one reliable way to give the memory back
           immediately rather than whenever the collector gets round to it. */
        const release = () => { for (const c of composites) { c.width = 0; c.height = 0; } };
        if (!committed) { release(); return; }   // superseded; previous view left intact

        /* Confirm the GPU actually drew the echo we know is in these frames.
           On some devices WebGL yields a blank canvas with no error at all, and
           the radar then looks broken while the plain-image card beside it works
           fine. Rather than diagnose every cause, check the result and switch
           to images if it came out empty.

           Probe the frame with the MOST echo, not whichever is current. The
           newest scan is often the one with a cell just leaving the view, and
           a probe of a near-empty frame reported "nothing drawn" for a GPU
           that was working perfectly — which switched smooth motion off on
           every opening, and looked exactly like the setting doing nothing. */
        const richest = composites.reduce((b, c, i) => (c.echoPct > composites[b].echoPct ? i : b), 0);
        const drawn = composites[richest].echoPct > 1 ? flowR.probe(richest) : -1;
        // one toast: a second one straight after replaced this and was never seen
        dbg(`${layer.label}: GPU build ok, ${flowR.frameCount} frames, probe ${drawn} · ${flowR.report}`);
        if (drawn === 0) {
          console.warn('WebGL radar produced an empty frame; using images instead');
          say('Smooth motion drew nothing on this device — showing standard frames');
          useFlow = false;
          glCanvas.remove();
          paintSmoothButton(false);
        } else {
          release();                     // the cross-fade fallback below still needs them otherwise
          ready = true;
          frameLayer.classList.remove('reloading');
          updateLoading(1, 1);
          showFrame(idx, 0);
          return;
        }
      } catch (e) {
        console.warn('flow renderer failed, falling back to cross-fade', e);
        say(`Smooth motion failed (${e?.message ?? e}) — showing standard frames`);
        useFlow = false;
        glCanvas.remove();
        paintSmoothButton(false);
      }
    }

    // Fallback: stack the composited frames and cross-fade between them.
    clearFrames();
    dbg(`${layer.label}: cross-fade fallback with ${composites.length} frames`);
    composites.forEach((c, i) => {
      const g = document.createElement('div');
      g.className = 'rd-frame';
      g.style.opacity = i === idx ? '1' : '0';
      c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
      g.appendChild(c);
      frameLayer.appendChild(g);
    });
    ready = true;
    frameLayer.classList.remove('reloading');
    updateLoading(total, total);
    showFrame(idx, 0);
  }

  function updateLoading(done, total, label = 'Loading radar') {
    const bar = host.querySelector('#rd-loading');
    if (!bar) return;
    if (done >= total) {
      bar.hidden = true;
      playBtn.disabled = false;
      playBtn.removeAttribute('aria-disabled');
      return;
    }
    bar.hidden = false;
    bar.querySelector('.rd-loadtext').textContent =
      `${label}… ${Math.round((done / total) * 100)}%`;
    bar.querySelector('.rd-loadfill').style.width = `${(done / total) * 100}%`;
    playBtn.disabled = true;
    playBtn.setAttribute('aria-disabled', 'true');
  }

  /* `frac` is how far past frame `i` we are, 0..1. In flow mode that drives
     the GPU warp; in fallback mode only whole frames exist so it is ignored. */
  function showFrame(i, frac = 0) {
    idx = Math.max(0, Math.min(frames.length - 1, i));

    if (useFlow && flowR) {
      /* Nothing to do while a rebuild is in flight — the settle step after a
         pan or zoom calls this before the new frames exist. This used to fall
         through to the branch below, which walked every child of the frame
         layer setting opacity, and the WebGL canvas is one of those children.
         It got opacity 0, nothing in this path ever set it back, and the map
         went blank after the first zoom. */
      if (ready) flowR.draw(idx, frac);
    } else {
      frameLayer.querySelectorAll('.rd-frame').forEach((g, k) => { g.style.opacity = k === idx ? '1' : '0'; });
    }

    slider.value = String(idx);
    paintStamp();
  }

  /* The scan time is the whole point of a radar loop — which moment am I
     looking at, and how current is it. Shows the age too, because "7:42" tells
     you nothing unless you also know what time it is now. */
  function paintStamp() {
    const t = frames[idx];
    if (!t) return;
    const layer = currentLayer();
    const time = new Intl.DateTimeFormat('en-CA',
      { hour: 'numeric', minute: '2-digit', timeZone: tz || undefined }).format(t);
    const deltaMin = Math.round((t.getTime() - Date.now()) / 60000);

    /* A forecast loop and an observation loop need opposite wording: "50 min
       ago" is simply wrong for a model hour that has not happened yet. */
    if (layer.timeMode === 'future') {
      const h = Math.round(deltaMin / 60);
      const when = h <= 0 ? 'now' : h === 1 ? 'in 1 hour' : `in ${h} hours`;
      stamp.innerHTML = `${time} <span class="rd-age">forecast · ${when}</span>`;
      return;
    }

    const mins = Math.max(0, -deltaMin);
    const age = mins < 1 ? 'just now' : mins === 1 ? '1 min ago' : `${mins} min ago`;
    const newest = idx === frames.length - 1;
    stamp.innerHTML = `${time} <span class="rd-age">${newest ? `latest · ${age}` : age}</span>`;
  }

  function setLayer(key) {
    if (key === state.radarLayer) return;
    set('radarLayer', key);
    host.querySelectorAll('[data-layer]').forEach((b) =>
      b.classList.toggle('on', b.dataset.layer === key));

    const l = LAYERS[key];
    host.querySelector('.rd-legendbtn').textContent = l.unit;
    host.querySelector('.rd-title b').textContent = l.label;
    paintLegend(l);
    applySoftening(l);
    // an open legend describing the layer you just left is worse than none
    closeLegend();

    slider.disabled = !l.animated;
    playBtn.hidden = !l.animated;
    slider.hidden = !l.animated;
    stop();
    if (!l.particles) { windLayer?.stop(); windLayer?.clear(); }

    emptyDismissed = false;
    setEmptyNotice(true);
    hideLayerError();
    // loadLayerTimes owns the reload: it rebuilds the frame list for this
    // layer's own time axis and only then redraws. Calling drawFrames here as
    // well raced it, rendering the new layer against the old layer's times.
    loadLayerTimes();
  }

  /* Each overlay carries its own time axis — radar looks back over the last
     hour of scans, smoke looks forward over the model run — so the frame list
     has to be rebuilt whenever the layer changes, not just at startup. Getting
     this wrong is subtle: the smoke layer requested at radar timestamps returns
     mostly nothing, which looks like a broken layer rather than a wrong query. */
  async function loadLayerTimes() {
    const l = currentLayer();
    frames = [];
    if (!l.animated) { loadedFor = null; drawFrames(); return; }
    try {
      const t = await fetchFrameTimes(l.frames ?? FRAMES, l.wms[0], l.timeMode ?? 'past');
      frames = t;
      dbg(`${l.label}: ${t.length} time steps, ${useFlow ? 'smooth' : 'standard'} renderer`);
      idx = l.timeMode === 'future' ? 0 : Math.max(0, t.length - 1);
      slider.max = String(Math.max(0, t.length - 1));
      slider.value = String(idx);
      loadedFor = null;
      await drawFrames();
    } catch (e) {
      /* Same reasoning as a failed image: with no frame list the draw bails out
         early and whatever the previous layer left behind stays on screen,
         timestamp and all. Clear it and say so. */
      console.warn('layer times failed', e);
      dbg(`${l.label}: time axis failed — ${e?.message ?? e}`);
      clearFrames();
      frameLayer.classList.remove('reloading');
      ready = false;
      updateLoading(1, 1);
      stamp.innerHTML = `${l.label} <span class="rd-age">unavailable</span>`;
      showLayerError(l);
    }
  }

  /* ── wind overlay ──
     Independent of the data layer: it has its own canvases, its own fetch and
     its own idea of when it is stale, so switching between rain and smoke does
     not disturb it and reloading rain frames does not restart it. */
  const windCanvas = host.querySelector('#rd-wind');
  const windSpeedCanvas = host.querySelector('#rd-wind-speed');

  function paintWindButton() {
    const btn = host.querySelector('#rd-windbtn');
    if (!btn) return;
    btn.classList.toggle('on', state.windMode !== 'off');
    btn.classList.toggle('full', state.windMode === 'full');
    btn.setAttribute('aria-label', windLabel(state.windMode));
    btn.title = windLabel(state.windMode);
  }

  function cycleWind() {
    const next = WIND_MODES[(WIND_MODES.indexOf(state.windMode) + 1) % WIND_MODES.length];
    set('windMode', next);
    paintWindButton();
    host.dispatchEvent(new CustomEvent('radar-toast', {
      bubbles: true, detail: windLabel(next),
    }));
    applyWind();
  }

  async function applyWind() {
    const mode = state.windMode;
    const showSpeed = mode === 'full';

    if (mode === 'off') {
      windLayer?.stop();
      windLayer?.clear();
      windCanvas.hidden = true;
      windSpeedCanvas.hidden = true;
      return;
    }

    windCanvas.hidden = false;
    windSpeedCanvas.hidden = !showSpeed;
    windLayer ??= createWindLayer(windCanvas);
    windLayer.resize(W, H);

    // only refetch when the view actually moved
    const key = frameKey();
    if (key !== windKey && !windLoading) {
      windLoading = true;
      try {
        const grid = await fetchWindGrid(currentBounds());
        windLayer.setField(grid);
        windKey = key;
      } catch (e) {
        console.warn('wind grid failed', e);
      } finally { windLoading = false; }
    }
    if (showSpeed) windLayer.renderSpeedField(windSpeedCanvas);
    windLayer.start();
  }

  /* ── aurora overlay ──
     Drawn once per settled view at a quarter of the screen's resolution and
     scaled up: the grid is 1°, so finer pixels would only show its blockiness.
     The canvas shares the frames' pan and pinch transform. */
  const auroraCanvas = host.querySelector('#rd-aurora');

  /* Two passes of a 3×3 box blur on the quarter-size image: the 1° grid's
     steps melt into a glow without leaning on a CSS filter. */
  function blurRGBA(d, w, h) {
    const tmp = new Uint8ClampedArray(d.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = [0, 0, 0, 0]; let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const k = (yy * w + xx) * 4, a = d[k + 3];
            // weight colour by alpha so transparent black does not darken the edge
            s[0] += d[k] * a; s[1] += d[k + 1] * a; s[2] += d[k + 2] * a; s[3] += a; n++;
          }
        }
        const k = (y * w + x) * 4;
        tmp[k] = s[3] ? s[0] / s[3] : 0; tmp[k + 1] = s[3] ? s[1] / s[3] : 0;
        tmp[k + 2] = s[3] ? s[2] / s[3] : 0; tmp[k + 3] = s[3] / n;
      }
      d.set(tmp);
    }
  }

  function paintAuroraButton() {
    const btn = host.querySelector('#rd-aurorabtn');
    btn?.classList.toggle('on', state.auroraMap === 'on');
  }

  function toggleAurora() {
    set('auroraMap', state.auroraMap === 'on' ? 'off' : 'on');
    paintAuroraButton();
    updateAttrib();
    say(state.auroraMap === 'on' ? 'Aurora forecast on · NOAA, next 30–90 minutes' : 'Aurora forecast off');
    applyAurora();
  }

  async function applyAurora() {
    if (state.auroraMap !== 'on') { auroraCanvas.hidden = true; return; }
    let a = auroraCached();
    try { a = await fetchAurora(); } catch (e) {
      if (!a) { say('Aurora forecast unavailable right now'); auroraCanvas.hidden = true; return; }
    }
    if (state.auroraMap !== 'on' || !a?.ovation) { auroraCanvas.hidden = true; return; }
    const s = 4, w = Math.ceil(W / s), h = Math.ceil(H / s);
    auroraCanvas.width = w; auroraCanvas.height = h;
    const ctx = auroraCanvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const left = cx - W / 2, top = cy - H / 2;
    const lons = Array.from({ length: w }, (_, i) => worldToLon(left + (i + 0.5) * s, z));
    for (let j = 0; j < h; j++) {
      const la = worldToLat(top + (j + 0.5) * s, z);
      if (Math.abs(la) < 30) continue;          // OVATION is empty this far from the poles
      for (let i = 0; i < w; i++) {
        const c = auroraColour(sampleOvation(a.ovation, la, lons[i]));
        if (!c) continue;
        const k = (j * w + i) * 4;
        img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = c[3];
      }
    }
    blurRGBA(img.data, w, h);
    ctx.putImageData(img, 0, 0);
    auroraCanvas.hidden = false;
    auroraCanvas.style.visibility = '';
  }

  function setBasemap(key) {
    set('mapTheme', key);
    host.querySelectorAll('[data-map]').forEach((b) =>
      b.classList.toggle('on', b.dataset.map === key));
    // some sources stop short of the deepest zooms
    const max = BASEMAPS[key].max ?? MAX_Z;
    if (z > max) setZoom(max);
    tileLayer.innerHTML = '';
    clearBack();
    drawTiles();
    updateAttrib();
  }

  function updateAttrib() {
    const el = host.querySelector('#rd-attrib');
    if (el) el.innerHTML = `Radar © Environment and Climate Change Canada${
      state.auroraMap === 'on' ? ' · Aurora: NOAA SWPC' : ''} · ${currentBasemap().attrib}`;
  }

  function render() { drawTiles(); drawFrames(); }

  function resize() {
    const r = map.getBoundingClientRect();
    if (Math.round(r.width) === W && Math.round(r.height) === H) return;
    W = Math.round(r.width); H = Math.round(r.height);
    loadedFor = null;
    render();
    placePin();
    applyAurora();
  }

  function placePin() {
    const pin = host.querySelector('.rd-pin');
    const px = lonToWorld(lon, z) - (cx - W / 2);
    const py = latToWorld(lat, z) - (cy - H / 2);
    pin.style.transform = `translate(${px}px, ${py}px)`;
    pin.style.display = px < 0 || py < 0 || px > W || py > H ? 'none' : 'block';
  }

  function setZoom(nz, ax = W / 2, ay = H / 2) {
    nz = Math.max(MIN_Z, Math.min(MAX_Z, nz));
    if (nz === z) return;
    // keep the point under (ax, ay) fixed across the zoom
    const gx = cx - W / 2 + ax, gy = cy - H / 2 + ay;
    const f = 2 ** (nz - z);
    cx = gx * f - ax + W / 2;
    cy = gy * f - ay + H / 2;
    keepBack(f);
    z = nz;
    auroraCanvas.style.visibility = 'hidden';   // drawn for the old zoom until the view settles
    tileLayer.innerHTML = '';
    loadedFor = null;
    render();
    placePin();
  }

  /* ── gestures ──
     The radar image is fetched for one exact bbox, so during a drag we slide
     the already-loaded frames by the distance panned rather than refetching on
     every pointermove; `anchor` remembers the centre the current image was
     rendered for. Pan offset and pinch scale go through separate CSS custom
     properties so neither clobbers the other's transform. */
  let drag = null, pinch = null, settle = null;
  const anchor = { cx: null, cy: null };

  const deferFrames = () => {
    clearTimeout(settle);
    settle = setTimeout(() => { drawFrames(); showFrame(idx); applyWind(); applyAurora(); }, 220);
  };

  const setPan = (dx, dy) => {
    map.style.setProperty('--rd-dx', `${dx}px`);
    map.style.setProperty('--rd-dy', `${dy}px`);
  };

  map.addEventListener('pointerdown', (e) => {
    if (pinch || e.pointerType === 'touch' && e.isPrimary === false) return;
    map.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
    anchor.cx = cx;
    anchor.cy = cy;
  });
  map.addEventListener('pointermove', (e) => {
    if (!drag || pinch) return;
    cx -= e.clientX - drag.x;
    cy -= e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY };
    drawTiles();
    placePin();
    setPan(anchor.cx - cx, anchor.cy - cy);
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    setPan(0, 0);
    anchor.cx = anchor.cy = null;
    deferFrames();
  };
  map.addEventListener('pointerup', endDrag);
  map.addEventListener('pointercancel', endDrag);

  map.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      drag = null;
      const [a, b] = e.touches;
      pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z };
    }
  }, { passive: true });
  map.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    const [a, b] = e.touches;
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const scale = d / pinch.d;
    map.style.setProperty('--rd-scale', String(scale));
  }, { passive: true });
  map.addEventListener('touchend', (e) => {
    if (!pinch || e.touches.length) return;
    const scale = Number(map.style.getPropertyValue('--rd-scale')) || 1;
    map.style.setProperty('--rd-scale', '1');
    setZoom(Math.round(pinch.z + Math.log2(scale)));
    pinch = null;
    deferFrames();
  });

  map.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = map.getBoundingClientRect();
    setZoom(z + (e.deltaY < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top);
    deferFrames();
  }, { passive: false });

  map.addEventListener('dblclick', (e) => {
    const r = map.getBoundingClientRect();
    setZoom(z + 1, e.clientX - r.left, e.clientY - r.top);
    deferFrames();
  });

  /* ── controls ── */
  function stop() {
    playing = false;
    clearInterval(timer);
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    playBtn.classList.remove('on');
    playBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  }

  function play() {
    if (frames.length < 2 || !ready) return;
    playing = true;
    playBtn.classList.add('on');
    playBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
    clearInterval(timer);
    if (raf) cancelAnimationFrame(raf);

    if (useFlow && flowR) {
      /* Advance a continuous cursor and render the interpolated moment on every
         animation frame, so motion is genuinely smooth rather than stepped. */
      let pos = idx;
      let last = performance.now();
      const STEP_PER_SEC = 1 / 0.9;         // ~0.9s of wall clock per radar scan

      const tick = (now) => {
        if (!playing) return;
        pos += ((now - last) / 1000) * STEP_PER_SEC;
        last = now;
        if (pos >= frames.length - 1) pos = 0;
        showFrame(Math.floor(pos), pos - Math.floor(pos));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return;
    }

    // Fallback: step whole frames and let CSS cross-fade cover the gap.
    timer = setInterval(() => {
      showFrame(idx >= frames.length - 1 ? 0 : idx + 1);
    }, 620);
  }

  host.addEventListener('click', (e) => {
    const act = e.target.closest('[data-rd]')?.dataset.rd;
    if (act === 'in')  { setZoom(z + 1); deferFrames(); }
    if (act === 'out') { setZoom(z - 1); deferFrames(); }
    if (act === 'play') { playing ? stop() : play(); }
    const mapKey = e.target.closest('[data-map]')?.dataset.map;
    if (mapKey && BASEMAPS[mapKey]) { setBasemap(mapKey); return; }

    const layerKey = e.target.closest('[data-layer]')?.dataset.layer;
    if (layerKey && LAYERS[layerKey]) { setLayer(layerKey); return; }
    if (act === 'dismiss-fail') { hideLayerError(); return; }
    if (act === 'dismiss-empty') {
      emptyDismissed = true;
      host.querySelector('#rd-empty').hidden = true;
    }
    if (act === 'wind') { cycleWind(); paintLegend(currentLayer()); return; }
    if (act === 'aurora') { toggleAurora(); return; }
    if (act === 'smooth') {
      const next = useFlow ? 'images' : 'flow';
      setRenderer(next);
      if (state.radarRender === next) say(next === 'flow'
        ? 'Smooth motion on — frames between scans are estimated'
        : 'Raw scans — only what the radar actually saw');
      return;
    }
    if (act === 'close-legend') { closeLegend(); return; }
    if (act === 'legend') {
      const box = host.querySelector('#rd-legendbox');
      box.hidden = !box.hidden;
      e.target.closest('[data-rd]').classList.toggle('on', !box.hidden);
    }
    if (act === 'close') host.dispatchEvent(new CustomEvent('radar-close', { bubbles: true }));
  });

  slider.addEventListener('input', () => { stop(); showFrame(Number(slider.value)); });

  const ro = new ResizeObserver(resize);
  ro.observe(map);

  /* Keep the panel live: tick the "x min ago" every half minute, and every two
     minutes ask GeoMet whether a newer scan has published. ECCC issues one
     every six minutes, so leaving the radar open should follow the weather
     rather than freeze at whatever was current when it opened. */
  const ageTimer = setInterval(paintStamp, 30000);
  const pollTimer = setInterval(async () => {
    if (document.hidden || !ready) return;
    const l = currentLayer();
    if (!l.animated) return;
    try {
      /* Ask about the layer that is actually showing. This used to poll the
         radar's time axis unconditionally, so with smoke on screen a fresh
         radar scan replaced the smoke's hourly forecast times with six-minute
         radar times and redrew smoke against them — which GeoMet answers with
         nothing. That was the "smoke breaks after a while" bug. */
      const latest = await fetchFrameTimes(l.frames ?? FRAMES, l.wms[0], l.timeMode ?? 'past');
      if (currentLayer() !== l) return;        // switched layers while waiting
      const newest = latest[latest.length - 1];
      const had = frames[frames.length - 1];
      if (!newest || (had && newest.getTime() <= had.getTime())) return;

      const wasAtNewest = idx === frames.length - 1;
      const wasAtStart = idx === 0;
      frames = latest;
      slider.max = String(frames.length - 1);
      // follow the leading edge on radar; a forecast loop stays parked at "now"
      if (l.timeMode === 'future') { if (wasAtStart) idx = 0; }
      else if (wasAtNewest) idx = frames.length - 1;
      idx = Math.min(idx, frames.length - 1);
      loadedFor = null;
      await drawFrames();
    } catch { /* transient; the next tick tries again */ }
  }, 120000);

  /* ── start ── */
  (async () => {
    resize();
    updateAttrib();
    // reflect whichever overlay was last selected, not always the radar
    const l = currentLayer();
    host.querySelector('.rd-title b').textContent = l.label;
    host.querySelector('.rd-legendbtn').textContent = l.unit;
    paintLegend(l);
    applySoftening(l);
    playBtn.hidden = !l.animated;
    slider.hidden = !l.animated;
    paintWindButton();
    paintAuroraButton();
    applyAurora();
    // the saved preference goes through the same switch as the button
    setRenderer(state.radarRender === 'flow' ? 'flow' : 'images');
    await loadLayerTimes();
    applyWind();
  })();

  return {
    destroy() {
      stop();
      clearInterval(ageTimer);
      clearInterval(pollTimer);
      ro.disconnect();
      try { flowR?.destroy(); } catch { /* context may already be gone */ }
      host.innerHTML = '';
    },
  };
}
