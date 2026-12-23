const MAP_STYLES = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

const MAP_STYLE_STORAGE_KEY = 'citas_map_style_v1';

const THEME_PIN_COLORS = {
  calido: { porIr: '#E05A47', visitado: '#2B1E1A', stroke: '#FAF5F0' },
  oscuro: { porIr: '#EB6854', visitado: '#4F9D78', stroke: '#F6EFEA' },
  pastel: { porIr: '#DF6A8A', visitado: '#569E82', stroke: '#FFFFFF' },
};

export const PIN_STYLES = [
  { id: 'cubiertos', label: 'Cubiertos' },
  { id: 'logo', label: 'Corazón logo' },
  { id: 'clasico', label: 'Punto común' },
  { id: 'copa', label: 'Brindis' },
  { id: 'avatar', label: 'Mi foto' },
];

export function renderPinHtml({
  pinStyle = 'cubiertos',
  outerColor = '#E05A47',
  innerColor = '#FAF5F0',
  strokeColor = '#FAF5F0',
  favorite = false,
  avatarUrl = '',
  sizeClass = 'modern-marker-pin',
}) {
  const favDot = favorite
    ? '<circle cx="29" cy="7" r="5" fill="#F4A261" stroke="#2B1E1A" stroke-width="1.4"/>'
    : '';

  if (pinStyle === 'avatar' && avatarUrl) {
    const safeUrl = avatarUrl.replace(/"/g, '&quot;');
    return `
      <div class="${sizeClass} modern-marker-pin-avatar" style="--pin-ring:${outerColor}">
        <img src="${safeUrl}" alt="" width="30" height="30" referrerPolicy="no-referrer">
        ${favorite ? '<span class="pin-fav-badge" aria-hidden="true"></span>' : ''}
      </div>
    `;
  }

  let centerGlyph = `<circle cx="18" cy="16" r="5.2" fill="${innerColor}" stroke="#FAF5F0" stroke-width="1.8"/>`;

  if (pinStyle === 'cubiertos') {
    centerGlyph = `
      <g stroke="#FAF5F0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path d="M14.2 10.5v4.3m-1.6-4.3v3a1.6 1.6 0 0 0 3.2 0v-3m-1.6 4.3v6.2"/>
        <path d="M21.8 10.5c1.5 0 2.3 1.5 2.3 3.3 0 1.4-.7 2.5-1.7 2.8v4.4h-1.2v-4.4c-1-.3-1.7-1.4-1.7-2.8 0-1.8.8-3.3 2.3-3.3Z" fill="#FAF5F0" stroke="none"/>
      </g>
    `;
  } else if (pinStyle === 'logo') {
    centerGlyph = `
      <circle cx="18" cy="16" r="8.6" fill="#FAF5F0"/>
      <path d="M18 21.8c-3.8-2.4-6-4.7-6-7.1a3.2 3.2 0 0 1 5.6-2.1l.4.5.4-.5a3.2 3.2 0 0 1 5.6 2.1c0 2.4-2.2 4.7-6 7.1Z" fill="#E05A47"/>
      <path d="M18 21.8c3.8-2.4 6-4.7 6-7.1a3.2 3.2 0 0 0-5.6-2.1l-.4.5v8.7Z" fill="#F4A261"/>
      <circle cx="18" cy="10.2" r="1.4" fill="#2B1E1A"/>
    `;
  } else if (pinStyle === 'copa') {
    centerGlyph = `
      <g stroke="#FAF5F0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <path d="M14 10.5h8l-.8 4.4a3.2 3.2 0 0 1-6.4 0L14 10.5Z" fill="#FAF5F0" fill-opacity="0.22"/>
        <path d="M18 17.7v4.3M15.2 22h5.6"/>
      </g>
    `;
  }

  return `
    <svg class="${sizeClass}" viewBox="0 0 36 44" fill="none" aria-hidden="true">
      <path d="M18 2C9.95 2 3.5 8.45 3.5 16.5c0 10.5 14.5 24.5 14.5 24.5s14.5-14 14.5-24.5C32.5 8.45 26.05 2 18 2Z"
            fill="${outerColor}" stroke="${strokeColor}" stroke-width="2.4"/>
      ${centerGlyph}
      ${favDot}
    </svg>
  `;
}

export function parseGoogleMapsUrl(rawUrl) {
  const text = (rawUrl || '').trim();
  if (!text) return null;

  let lat = null;
  let lng = null;
  let name = '';

  // Pattern 1: !3dLAT!4dLNG (most accurate pin coordinates in Google Maps URLs)
  const bangMatch = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (bangMatch) {
    lat = Number(Number(bangMatch[1]).toFixed(6));
    lng = Number(Number(bangMatch[2]).toFixed(6));
  }

  // Pattern 2: @lat,lng,zoom
  if (lat === null) {
    const atMatch = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      lat = Number(Number(atMatch[1]).toFixed(6));
      lng = Number(Number(atMatch[2]).toFixed(6));
    }
  }

  // Pattern 3: ?q=lat,lng or query=lat,lng
  if (lat === null) {
    const qMatch = text.match(/[?&](?:q|query)=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (qMatch) {
      lat = Number(Number(qMatch[1]).toFixed(6));
      lng = Number(Number(qMatch[2]).toFixed(6));
    }
  }

  // Extract place name from /maps/place/Name+Here/
  const placeMatch = text.match(/\/maps\/place\/([^/@?]+)/);
  if (placeMatch) {
    try {
      name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      name = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  return { lat, lng, name, url: text };
}

export class MapController {
  constructor(containerId, callbacks) {
    this.containerId = containerId;
    this.callbacks = callbacks;
    this.markers = new Map();
    this.userLocationMarker = null;
    this.pinMode = false;
    this.selectedId = null;
    this.uiTheme = document.documentElement.getAttribute('data-theme') || 'calido';
    this.preferredDayStyle = localStorage.getItem(MAP_STYLE_STORAGE_KEY) || 'positron';
    if (!MAP_STYLES[this.preferredDayStyle] || this.preferredDayStyle === 'dark') {
      this.preferredDayStyle = 'positron';
    }
    this.currentStyle = this.uiTheme === 'oscuro' ? 'dark' : this.preferredDayStyle;

    this.map = new maplibregl.Map({
      container: containerId,
      style: MAP_STYLES[this.currentStyle],
      center: [-58.4305, -34.5889], // [lng, lat]
      zoom: 13,
      attributionControl: { compact: true },
    });

    this.map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      'bottom-right'
    );

    const collapseMobileAttrib = () => {
      const attrib = document
        .getElementById(containerId)
        ?.querySelector('.maplibregl-ctrl-attrib');
      if (attrib) {
        attrib.classList.remove('maplibregl-compact-show');
        attrib.removeAttribute('open');
      }
    };
    this.map.on('load', collapseMobileAttrib);
    this.map.on('styledata', () => setTimeout(collapseMobileAttrib, 80));
    setTimeout(collapseMobileAttrib, 250);

    this.map.on('click', (event) => {
      if (!this.pinMode) return;
      const { lng, lat } = event.lngLat;
      this.setPinMode(false);
      this.callbacks.onMapPickLocation({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
      });
    });
  }

  setMapStyle(styleKey) {
    if (!MAP_STYLES[styleKey] || styleKey === this.currentStyle) return;
    this.currentStyle = styleKey;
    if (styleKey !== 'dark') {
      this.preferredDayStyle = styleKey;
      localStorage.setItem(MAP_STYLE_STORAGE_KEY, styleKey);
    }
    this.map.setStyle(MAP_STYLES[styleKey]);
  }

  setUiTheme(themeName) {
    this.uiTheme = THEME_PIN_COLORS[themeName] ? themeName : 'calido';
    const targetStyle = this.uiTheme === 'oscuro' ? 'dark' : this.preferredDayStyle;
    if (targetStyle !== this.currentStyle) {
      this.currentStyle = targetStyle;
      this.map.setStyle(MAP_STYLES[targetStyle]);
    }
  }

  setUserLocation(lat, lng) {
    if (this.userLocationMarker) {
      this.userLocationMarker.setLngLat([Number(lng), Number(lat)]);
      return;
    }
    const el = document.createElement('div');
    el.className = 'user-location-marker';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Tu ubicación actual');
    el.innerHTML = `
      <span class="user-location-pulse" aria-hidden="true"></span>
      <span class="user-location-dot" aria-hidden="true"></span>
    `;
    this.userLocationMarker = new maplibregl.Marker({
      element: el,
      anchor: 'center',
    })
      .setLngLat([Number(lng), Number(lat)])
      .addTo(this.map);
  }

  setPinMode(enabled) {
    this.pinMode = Boolean(enabled);
    const el = document.getElementById(this.containerId);
    if (el) {
      el.classList.toggle('is-pinning', this.pinMode);
    }
    this.callbacks.onPinModeChange(this.pinMode);
  }

  buildMarkerElement(place, author, isSelected) {
    const palette = THEME_PIN_COLORS[this.uiTheme] || THEME_PIN_COLORS.calido;
    const outerColor = place.status === 'visitado' ? palette.visitado : palette.porIr;
    const innerColor = author?.color || '#FAF5F0';
    const pinStyle = author?.pinStyle || 'cubiertos';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `modern-marker${isSelected ? ' is-selected' : ''}`;
    btn.setAttribute(
      'aria-label',
      `${place.name}, ${place.status === 'visitado' ? 'Visitado' : 'Por ir'}`
    );

    const pinMarkup = renderPinHtml({
      pinStyle,
      outerColor,
      innerColor,
      strokeColor: palette.stroke,
      favorite: Boolean(place.favorite),
      avatarUrl: author?.avatarUrl || '',
    });

    btn.innerHTML = `${pinMarkup}<span class="modern-marker-label"></span>`;
    btn.querySelector('.modern-marker-label').textContent = place.name;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSelectPlace(place.id);
    });

    return btn;
  }

  buildPopupContent(place) {
    const statusLabel = place.status === 'visitado' ? 'Visitado' : 'Por ir';
    const popupEl = document.createElement('div');

    const titleEl = document.createElement('h3');
    titleEl.className = 'map-popup-title';
    titleEl.textContent = place.name;

    const metaEl = document.createElement('p');
    metaEl.className = 'map-popup-meta';
    metaEl.textContent = `${statusLabel}, ${place.category}${place.neighborhood ? `, ${place.neighborhood}` : ''}`;

    const btnEl = document.createElement('button');
    btnEl.type = 'button';
    btnEl.className = 'map-popup-btn';
    btnEl.textContent = 'Ver ficha y fotos';
    btnEl.addEventListener('click', () => {
      this.callbacks.onSelectPlace(place.id);
    });

    popupEl.append(titleEl, metaEl, btnEl);
    return popupEl;
  }

  syncPlaces(places, usersById, selectedPlaceId) {
    this.selectedId = selectedPlaceId;

    for (const marker of this.markers.values()) {
      marker.remove();
    }
    this.markers.clear();

    for (const place of places) {
      if (Number.isNaN(Number(place.lat)) || Number.isNaN(Number(place.lng))) continue;
      const author = usersById.get(place.recommendedBy || place.createdBy);
      const isSelected = place.id === selectedPlaceId;
      const el = this.buildMarkerElement(place, author, isSelected);

      const popup = new maplibregl.Popup({
        offset: [0, -34],
        closeButton: true,
        maxWidth: '240px',
      }).setDOMContent(this.buildPopupContent(place));

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
      })
        .setLngLat([Number(place.lng), Number(place.lat)])
        .setPopup(popup)
        .addTo(this.map);

      if (isSelected) {
        marker.getElement().style.zIndex = '10';
      }

      this.markers.set(place.id, marker);
    }
  }

  flyTo(lat, lng, zoom = 15.5) {
    this.map.flyTo({
      center: [Number(lng), Number(lat)],
      zoom,
      duration: 600,
      essential: true,
    });
  }

  focusPlace(place) {
    if (!place) return;
    this.flyTo(place.lat, place.lng, Math.max(this.map.getZoom(), 15.2));
    const marker = this.markers.get(place.id);
    if (marker) {
      marker.togglePopup();
    }
  }

  fitAllPlaces(places) {
    if (!places || places.length === 0) return;
    if (places.length === 1) {
      this.map.jumpTo({
        center: [Number(places[0].lng), Number(places[0].lat)],
        zoom: 14.5,
      });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    for (const p of places) {
      bounds.extend([Number(p.lng), Number(p.lat)]);
    }
    this.map.fitBounds(bounds, {
      padding: { top: 90, right: 110, bottom: 110, left: 95 },
      maxZoom: 14.8,
      duration: 450,
    });
  }

  getCenterCoords() {
    const c = this.map.getCenter();
    return {
      lat: Number(c.lat.toFixed(6)),
      lng: Number(c.lng.toFixed(6)),
    };
  }

  invalidateSize() {
    setTimeout(() => this.map.resize(), 60);
  }

  async reverseGeocode(lat, lng) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=es`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      const addr = data.address || {};
      const street = [addr.road, addr.house_number].filter(Boolean).join(' ');
      const neighborhood = addr.suburb || addr.neighbourhood || addr.quarter || addr.city_district || addr.city || '';
      return {
        address: street || data.display_name || '',
        neighborhood,
      };
    } catch {
      return null;
    }
  }

  async searchAddress(query) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&accept-language=es&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error('No se pudo consultar el servicio de direcciones.');
    }
    const items = await res.json();
    return items.map((item) => {
      const addr = item.address || {};
      const street = [addr.road, addr.house_number].filter(Boolean).join(' ');
      const neighborhood = addr.suburb || addr.neighbourhood || addr.quarter || addr.city || addr.town || '';
      return {
        title: item.name || street || item.display_name.split(',')[0],
        subtitle: item.display_name,
        address: street || item.display_name.split(',').slice(0, 2).join(', '),
        neighborhood,
        lat: Number(Number(item.lat).toFixed(6)),
        lng: Number(Number(item.lon).toFixed(6)),
      };
    });
  }
}
