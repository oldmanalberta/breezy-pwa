/* localStorage-backed settings, saved places, and last-good weather payload
   (so the app opens with real content when the phone is offline). */

const KEY = 'breezy.v1';

const DEFAULTS = {
  unit: 'C',
  textSize: 'normal',     // small | normal | large, on top of the phone's Text Size
  wind: 'kmh',
  source: 'auto',
  fx: 'on',
  accent: 'blue',          // key into TINTS or PALETTES in icons.js; 'sky' follows the weather
  customPalette: null,     // five #RRGGBB, in role order, for the Custom palette
  mapTheme: 'terrain',     // radar base map key, see BASEMAPS in radar.js
  /* Renderer for the radar overlay: 'images' | 'flow'.
     Deliberately a new key rather than reusing radarFlow — that one already
     defaulted to on in saved settings, and this needs to flip to the renderer
     that actually works on hardware where WebGL silently draws nothing.
     Smooth ('flow') is the default since rev 2; setRenderer in radar.js still
     drops to 'images' where WebGL2 is missing or the context is lost. */
  radarRender: 'flow',
  radarDebug: 'off',       // toast each radar loading stage, for bug reports
  radarRev: 2,             // see the migration in read()
  radarLayer: 'precip',    // data overlay: precip | smoke
  /* Wind is not one of those — it rides on top of whichever is showing.
     off | particles | full (particles plus speed shading underneath) */
  windMode: 'off',
  auroraMap: 'off',        // NOAA aurora forecast drawn over the radar map
  dailyMode: 'conditions', // which series the daily panel charts
  historyYears: 1,         // how far back the historical card looks
  order: null,             // card order; null means the default arrangement
  places: [],              // [{id,name,admin,cc,lat,lon,tz,current?:bool}]
  widgetPlaceId: null,     // starred location the widgets show; null follows whichever is open
  activeId: null,
};

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const s = { ...DEFAULTS, ...saved };
    /* save() writes every key, so a changed default never reaches anyone who
       has opened the app before. Smooth motion now renders reliably and
       became the default in rev 2, and diagnostics were left on during its
       testing, so reset both once for existing installs. */
    if ((saved.radarRev ?? 0) < 2) {
      s.radarRender = 'flow';
      s.radarDebug = 'off';
      s.radarRev = 2;
    }
    return s;
  } catch { return { ...DEFAULTS }; }
}

export const state = read();

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
}

export function set(k, v) { state[k] = v; save(); }

export function addPlace(p) {
  const i = state.places.findIndex((x) => x.id === p.id);
  if (i >= 0) state.places[i] = { ...state.places[i], ...p };
  else state.places.push(p);
  state.activeId = p.id;
  save();
}

export function removePlace(id) {
  state.places = state.places.filter((p) => p.id !== id);
  if (state.activeId === id) state.activeId = state.places[0]?.id ?? null;
  if (state.widgetPlaceId === id) state.widgetPlaceId = null;
  save();
}

export const activePlace = () =>
  state.places.find((p) => p.id === state.activeId) ?? state.places[0] ?? null;

/* ── weather cache, keyed by place ── */
const CK = (id) => `breezy.wx.${id}`;

export function cacheWeather(id, data) {
  try {
    localStorage.setItem(CK(id), JSON.stringify({ at: Date.now(), data }));
  } catch { /* quota */ }
}

export function readCache(id, maxAgeMs = 6 * 3600e3) {
  try {
    const raw = JSON.parse(localStorage.getItem(CK(id)) || 'null');
    if (!raw || Date.now() - raw.at > maxAgeMs) return null;
    return { age: Date.now() - raw.at, data: revive(raw.data) };
  } catch { return null; }
}

/* JSON.parse gives back strings where Dates were — put them back. */
const DATE_KEYS = new Set(['time', 'date', 'sunrise', 'sunset', 'updated', 'checked', 'observed', 'issued', 'expires']);
function revive(o) {
  if (Array.isArray(o)) return o.map(revive);
  if (o && typeof o === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      out[k] = DATE_KEYS.has(k) && typeof v === 'string' ? new Date(v) : revive(v);
    }
    return out;
  }
  return o;
}
