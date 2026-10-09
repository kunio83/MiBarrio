import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { House, Position } from '../shared/types';

type Point = { lat: number; lng: number };
interface Props { houses: House[]; house?: House; position: Position | null; stale: boolean; live: boolean; center: Point }

export function IncidentLocationMap(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null), layer = useRef<L.LayerGroup | null>(null);
  const current = useRef(props); current.current = props;
  const [failed, setFailed] = useState(false), [follow, setFollow] = useState(true);
  const focus = props.position ?? (props.house?.lat != null && props.house.lng != null ? { lat: props.house.lat, lng: props.house.lng } : null);
  function locate() {
    if (focus) { setFollow(true); map.current?.setView([focus.lat, focus.lng], 18, { animate: false }); }
  }
  function neighborhood() {
    setFollow(false);
    const located = props.houses.filter((h): h is House & Point => h.lat !== null && h.lng !== null);
    if (located.length) map.current?.fitBounds(L.latLngBounds(located.map(h => [h.lat, h.lng])), { padding: [28, 28], maxZoom: 18, animate: false });
    else map.current?.setView([props.center.lat, props.center.lng], 18, { animate: false });
  }
  useEffect(() => {
    if (!host.current) return;
    const p = current.current.position ?? current.current.house;
    const center = p?.lat != null && p.lng != null ? p as Point : current.current.center;
    const instance = L.map(host.current, { scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false }).setView([center.lat, center.lng], 18);
    map.current = instance; layer.current = L.layerGroup().addTo(instance);
    const tiles = L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(instance);
    tiles.on('tileerror', () => setFailed(true)); tiles.on('tileload', () => setFailed(false));
    instance.on('dragstart zoomstart', (event: L.LeafletEvent) => { if (event.type === 'dragstart' || (event as L.LeafletEvent & { originalEvent?: Event }).originalEvent) setFollow(false); });
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false })); observer.observe(host.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; layer.current = null; };
  }, []);
  useEffect(() => {
    const group = layer.current; if (!group) return;
    group.clearLayers();
    for (const h of props.houses) {
      if (h.lat === null || h.lng === null) continue;
      const affected = h.code === props.house?.code;
      const label = document.createElement('span'); label.textContent = h.code;
      label.className = `house-pin incident-house-pin ${affected ? 'affected-house' : ''}`;
      const icon = L.divIcon({ html: label, className: 'house-pin-container', iconSize: [32, 32], iconAnchor: [16, 16] });
      const marker = L.marker([h.lat, h.lng], { icon, autoPanOnFocus: false, title: affected ? `Vivienda registrada: ${h.label}` : h.label, alt: `Casa ${h.code}` }).addTo(group);
      const tooltip = document.createElement('span'); tooltip.textContent = affected ? `${h.label} · Vivienda registrada` : h.label;
      marker.bindTooltip(tooltip, { direction: 'top' });
    }
    if (props.position) {
      const p = props.position;
      const color = props.stale ? '#667085' : '#2563eb';
      L.circle([p.lat, p.lng], { radius: p.accuracy, color, weight: 1, fillOpacity: .1, interactive: false }).addTo(group);
      const dot = document.createElement('span'); dot.className = `person-location-pin ${props.stale ? 'stale' : ''}`;
      const icon = L.divIcon({ html: dot, className: 'person-location-container', iconSize: [24, 24], iconAnchor: [12, 12] });
      const label = props.live && !props.stale ? 'Última ubicación del seguimiento' : 'Último punto GPS compartido';
      const tooltip = document.createElement('span'); tooltip.textContent = label;
      L.marker([p.lat, p.lng], { icon, autoPanOnFocus: false, title: label, alt: label, zIndexOffset: 1000 }).addTo(group).bindTooltip(tooltip, { direction: 'top' });
    }
  }, [props.houses, props.house?.code, props.position?.lat, props.position?.lng, props.position?.accuracy, props.stale, props.live]);
  useEffect(() => {
    if (follow && focus) map.current?.panTo([focus.lat, focus.lng], { animate: false });
  }, [focus?.lat, focus?.lng, follow]);
  return <div className="incident-map-wrapper">
    <div ref={host} className="incident-location-map" role="region" aria-label="Mapa de ubicación del aviso" />
    {failed && <p className="warning-text" role="status">No pudo cargar el fondo del mapa. Los puntos siguen visibles; podés abrir el mapa externo.</p>}
    <div className="incident-map-legend">{props.position && <span><i className={`legend-person ${props.stale ? 'stale' : ''}`} />{props.live ? 'Último GPS recibido' : 'Punto GPS compartido'}</span>}{props.house?.lat != null && <span><i className="legend-house" />Casa {props.house.code} · referencia</span>}</div>
    <div className="mapping-actions"><button className="button subtle" disabled={!focus} onClick={locate}>{props.position ? 'Centrar ubicación' : 'Centrar casa'}</button><button className="button subtle" onClick={neighborhood}>Ver barrio</button></div>
    <a className="text-button" href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Reportar un problema del mapa</a>
  </div>;
}
