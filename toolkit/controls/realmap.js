// An optional real map for the GPS card: satellite or street tiles under your position and zones.
// Leaflet and the map pictures come from the internet, and only when this is chosen. The plain
// diagram (gpsmap.js) stays the default and works offline.

import { drawDial } from './gpsmap.js?v=43';

const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet';
const LAYERS = {
  satellite: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'Imagery © Esri, Maxar, Earthstar Geographics'],
  street: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap contributors'],
};
const ACCENT = '#ff5a1f'; // zones, so they show on both kinds of map

let loading = null;
function loadLeaflet() {
  loading ??= new Promise((done, fail) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = LEAFLET + '.min.css';
    const js = document.createElement('script');
    js.src = LEAFLET + '.min.js';
    js.onload = () => done(window.L);
    js.onerror = () => { loading = null; fail(new Error('The map did not load. Check the internet.')); };
    document.head.append(css, js);
  });
  return loading;
}

// Metres to degrees, near enough over a few hundred metres.
export const squareAround = (centre, size) => {
  const dLat = size / 111320;
  const dLon = size / (111320 * Math.cos((centre.latitude * Math.PI) / 180));
  return [[centre.latitude - dLat, centre.longitude - dLon], [centre.latitude + dLat, centre.longitude + dLon]];
};

export function createRealMap(box, dial, onAddZone) {
  let L = null;
  let map = null;
  let tiles = null;
  let kind = null;
  let drawn = null; // the things drawn on top, cleared and redrawn on each update
  let fitted = false;

  return {
    // Loads Leaflet the first time, then shows this kind of map ('satellite' or 'street').
    async show(next) {
      L ??= await loadLeaflet();
      if (!map) {
        map = L.map(box, { zoomControl: true, attributionControl: true, maxZoom: 20 });
        map.setView([0, 0], 2);
        map.on('contextmenu', (e) => onAddZone(e.latlng.lat, e.latlng.lng)); // a long press on a phone
        drawn = L.layerGroup().addTo(map);
      }
      if (kind !== next) {
        if (tiles) map.removeLayer(tiles);
        const [url, credit] = LAYERS[next];
        tiles = L.tileLayer(url, { maxNativeZoom: 19, maxZoom: 20, attribution: credit }).addTo(map);
        kind = next;
      }
      setTimeout(() => map.invalidateSize(), 0); // it was hidden when it was made
    },
    get ready() { return Boolean(map); },
    // view is from gps.view(): where the centre, you and the zones are.
    update(view, heading) {
      if (!map || !view) return;
      drawn.clearLayers();
      L.rectangle(squareAround(view.centre, view.size), { color: ACCENT, weight: 1, dashArray: '4 4', fill: false, interactive: false }).addTo(drawn);
      for (const z of view.zones) {
        L.circle([z.latitude, z.longitude], { radius: z.radius, color: ACCENT, weight: 2, fillColor: ACCENT, fillOpacity: z.inside ? 0.45 : 0.12, interactive: false })
          .bindTooltip(z.name, { permanent: true, direction: 'center', className: 'zone-tip' }).addTo(drawn);
      }
      if (view.hereLL) L.circleMarker([view.hereLL.latitude, view.hereLL.longitude], { radius: 7, color: '#ffffff', weight: 3, fillColor: '#111111', fillOpacity: 1, interactive: false }).addTo(drawn);
      if (!fitted) {
        fitted = true;
        map.setView([view.centre.latitude, view.centre.longitude], 18);
      }
      if (heading !== null) {
        dial.width = dial.height = 132;
        const g = dial.getContext('2d');
        g.clearRect(0, 0, 132, 132);
        drawDial(g, 132, heading);
      }
      dial.hidden = heading === null;
    },
    forget() { fitted = false; }, // the next fix centres the map again
  };
}
