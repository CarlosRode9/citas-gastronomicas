const MAP_STYLES = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
};

const MAP_STYLE_STORAGE_KEY = 'citas_map_style_v1';

export class MapController {
  constructor(containerId, callbacks) {
    this.containerId = containerId;
    this.callbacks = callbacks;
    this.markers = new Map();
    this.pinMode = false;
    this.selectedId = null;
    this.currentStyle = localStorage.getItem(MAP_STYLE_STORAGE_KEY) || 'positron';
    if (!MAP_STYLES[this.currentStyle]) {
      this.currentStyle = 'positron';
    }

    this.map = new maplibregl.Map({
      container: containerId,
      style: MAP_STYLES[this.currentStyle],
      center: [-58.4305, -34.5889], // [lng, lat]
      zoom: 13,
      attributionControl: true,
    });

    this.map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      'bottom-right'
    );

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
    localStorage.setItem(MAP_STYLE_STORAGE_KEY, styleKey);
    this.map.setStyle(MAP_STYLES[styleKey]);
  }

  setPinMode(enabled) {
    this.pinMode = Boolean(enabled);
    const el = document.getElementById(this.containerId);
    if (el) {
      el.classList.toggle('is-pinning', this.pinMode);
    }
    this.callbacks.onPinModeChange(this.pinMode);
  }

  buildMarkerElement(place, authorColor, isSelected) {
    const outerColor = place.status === 'visitado' ? '#2B1E1A' : '#E05A47';
    const innerColor = authorColor || '#FAF5F0';
    const favoriteStar = place.favorite
      ? '<circle cx="27" cy="7" r="5" fill="#F4A261" stroke="#2B1E1A" stroke-width="1.4"/>'
      : '';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `modern-marker${isSelected ? ' is-selected' : ''}`;
    btn.setAttribute('aria-label', `${place.name}, ${place.status === 'visitado' ? 'Visitado' : 'Por ir'}`);
    btn.innerHTML = `
      <svg class="modern-marker-pin" viewBox="0 0 34 42" fill="none" aria-hidden="true">
        <path d="M17 2C9.27 2 3 8.27 3 16c0 10.2 14 23.5 14 23.5S31 26.2 31 16C31 8.27 24.73 2 17 2Z"
              fill="${outerColor}" stroke="#FAF5F0" stroke-width="2.5"/>
        <circle cx="17" cy="15.5" r="5.5" fill="${innerColor}" stroke="#FAF5F0" stroke-width="2"/>
        ${favoriteStar}
      </svg>
      <span class="modern-marker-label"></span>
    `;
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

    // Rebuild cleanly so label/color/selected state are always in sync
    for (const marker of this.markers.values()) {
      marker.remove();
    }
    this.markers.clear();

    for (const place of places) {
      if (Number.isNaN(Number(place.lat)) || Number.isNaN(Number(place.lng))) continue;
      const author = usersById.get(place.recommendedBy || place.createdBy);
      const isSelected = place.id === selectedPlaceId;
      const el = this.buildMarkerElement(place, author?.color, isSelected);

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
