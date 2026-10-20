import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { House } from '../shared/types';

export const barrioCenter = { lat: -34.927686, lng: -58.607191 }; // Reference supplied by the user; not individual house coordinates.
type Point = { lat: number; lng: number };
interface Props { caption?: string; pointLabel?: string; initialZoom?: number; houses: House[]; center: Point; selected: string; point: Point | null; picking: boolean; sequence?: boolean; pendingCodes?: string[]; onPick: (p: Point) => void; onSelect: (h: House) => void }

export function HousePickerMap(props: Props) {
  const host = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null), layer = useRef<L.LayerGroup | null>(null);
  const callbacks = useRef(props); callbacks.current = props;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!host.current) return;
    // Placement taps must not trigger Leaflet's default double-click zoom.
    const instance = L.map(host.current, { scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false }).setView([callbacks.current.center.lat, callbacks.current.center.lng], callbacks.current.initialZoom ?? 18);
    map.current = instance; layer.current = L.layerGroup().addTo(instance);
    const tiles = L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(instance);
    tiles.on('tileerror', () => setFailed(true));
    tiles.on('tileload', () => setFailed(false));
    instance.on('click', (e: L.LeafletMouseEvent) => { if (callbacks.current.picking) callbacks.current.onPick({ lat: e.latlng.lat, lng: e.latlng.lng }); });
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false })); observer.observe(host.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; layer.current = null; };
  }, []);
  useEffect(() => { map.current?.setView([props.center.lat, props.center.lng], props.initialZoom ?? 18); }, [props.center.lat, props.center.lng, props.initialZoom]);
  useEffect(() => {
    const group = layer.current; if (!group) return;
    group.clearLayers();
    function marker(p: Point, code: string, draft: boolean, house?: House) {
      const label = document.createElement('span'); label.textContent = code || '+';
      label.className = `house-pin ${draft ? 'draft' : ''}`;
      const icon = L.divIcon({ html: label, className: 'house-pin-container', iconSize: [32, 32], iconAnchor: [16, 16] });
      const pin = L.marker([p.lat, p.lng], { icon, draggable: draft && props.picking && !props.sequence, autoPanOnFocus: false, title: draft ? 'Ubicación pendiente de guardar' : house?.label, alt: props.pointLabel && draft ? props.pointLabel : props.caption && house ? house.label : `Casa ${code}`, bubblingMouseEvents: false }).addTo(group!);
      pin.getElement()?.setAttribute('aria-label', props.pointLabel && draft ? props.pointLabel : props.caption && house ? house.label : `Casa ${code}`);
      if (house) pin.on('click', () => {
        const current = callbacks.current;
        if (current.sequence) { if (current.picking) current.onPick(p); }
        else if (!draft) current.onSelect(house);
      });
      if (draft) pin.on('dragend', () => { const pos = pin.getLatLng(); callbacks.current.onPick({ lat: pos.lat, lng: pos.lng }); });
    }
    for (const h of props.houses) if (h.lat !== null && h.lng !== null && !(h.code === props.selected && props.point)) marker({ lat: h.lat, lng: h.lng }, h.code, props.pendingCodes?.includes(h.code) ?? false, h);
    if (props.point) marker(props.point, props.selected, true);
  }, [props.houses, props.point?.lat, props.point?.lng, props.selected, props.picking, props.sequence, props.pendingCodes]);
  return <div className="picker-map-wrapper"><div className={`picker-map ${props.picking ? 'picking' : ''}`} ref={host} aria-label={props.caption || "Mapa para ubicar las casas"} />
    {failed && <p className="warning-text">No se pudo cargar el fondo del mapa. Revisá tu conexión para ubicar el punto con precisión.</p>}
    <small>{props.caption || (props.sequence ? 'Cada toque ubica la siguiente casa. Los pines naranjas están pendientes de guardar.' : props.picking ? 'Tocá el mapa o mové el pin naranja. Después guardá la casa.' : 'Elegí una casa y activá «Marcar ubicación».')}</small>
    <a className="text-button" href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Reportar un problema del mapa</a>
    <a className="text-button map-reference" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${props.center.lat},${props.center.lng}`)}`} target="_blank" rel="noreferrer">Ver esta zona en Google Maps</a>
  </div>;
}
