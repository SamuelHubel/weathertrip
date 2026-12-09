import React, { useEffect, useState } from 'react';
import './tripMap.css';
import PointName from './PointName';
import { MapContainer, TileLayer, Polyline, Marker, Popup, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { weatherIcons, INCIDENTS, readConditions, isHighSeverity } from '../sky';
import { toF, toMph, mmToIn, cmToIn, compass } from '../units';
// same breakpoint as the page layout, so the map's padding matches where the panels sit
import { PHONE_QUERY as PHONE } from './DriveSheet';

const startIcon = L.divIcon({ className: 'pin pin-start', iconSize: [16, 16] });
const endIcon = L.divIcon({ className: 'pin pin-end', iconSize: [16, 16] });
const stopIcon = L.divIcon({ className: 'pin pin-stop', iconSize: [14, 14] });

const incidentIcon = (category) => L.divIcon({ className: 'incident-icon', iconSize: [26, 26], html: INCIDENTS[category]?.[0] ?? '⚠️' });

// frame a newly plotted route clear of the floating panels
function FitRoute({ geometry }) {
  const map = useMap();
  useEffect(() => {
    if (!geometry?.length) return;
    const phone = window.matchMedia?.(PHONE).matches;
    map.fitBounds(geometry, phone
      ? { paddingTopLeft: [20, 90], paddingBottomRight: [20, 180] }
      : { paddingTopLeft: [400, 60], paddingBottomRight: [420, 60] });
  }, [map, geometry]);
  return null;
}

function FlyTo({ lat, lon }) {
  const map = useMap();
  useEffect(() => {
    if (lat != null && lon != null) map.flyTo([lat, lon], Math.max(map.getZoom(), 8), { duration: 0.8 });
  }, [map, lat, lon]);
  return null;
}

function ZoomWatch({ onZoom }) {
  const map = useMapEvents({ zoomend: () => onZoom(map.getZoom()) });
  useEffect(() => onZoom(map.getZoom()), [map, onZoom]);
  return null;
}

function TripMap({ trip, time, selected, onSelect }) {
  const tiles = time === 'night' ? 'alidade_smooth_dark' : 'alidade_smooth';
  const focus = selected != null ? trip?.weather?.[selected]?.location : null;
  const [zoom, setZoom] = useState(4);
  // weather points are 80 km apart; skip enough of them to keep icons ~60px apart when zoomed out
  const step = Math.max(1, Math.ceil(90 / 2 ** zoom));
  const showPoint = (point, idx) => idx % step === 0 || idx === selected || isHighSeverity(readConditions(point));
  // zoomed out, only closures matter enough to show; everything else appears from zoom 8
  const showIncident = (incident) => zoom >= 8 || incident.category === 8;

  return (
    <div className="map-wrapper">
      <MapContainer center={[39.8, -98.6]} zoom={4} zoomControl={false} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          key={tiles}
          attribution='&copy; <a href="https://www.stadiamaps.com/" target="_blank">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/" target="_blank">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url={`https://tiles.stadiamaps.com/tiles/${tiles}/{z}/{x}/{y}{r}.png?api_key=${import.meta.env.VITE_STADIA_API_KEY}`}
        />

        <ZoomControl position="bottomleft" />
        <FitRoute geometry={trip?.route?.geometry} />
        <FlyTo lat={focus?.latitude} lon={focus?.longitude} />
        <ZoomWatch onZoom={setZoom} />

        {trip?.route?.geometry && (
          <Polyline positions={trip.route.geometry} pathOptions={{ className: 'route-line', weight: 5 }} />
        )}

        {trip?.start?.lat != null && (
          <Marker position={[trip.start.lat, trip.start.lon]} icon={startIcon}>
            <Popup>Origin</Popup>
          </Marker>
        )}

        {trip?.stops?.map((stop, idx) => (
          <Marker key={`stop-${idx}`} position={[stop.lat, stop.lon]} icon={stopIcon}>
            <Popup>Stop {idx + 1}</Popup>
          </Marker>
        ))}

        {trip?.end?.lat != null && (
          <Marker position={[trip.end.lat, trip.end.lon]} icon={endIcon}>
            <Popup>Destination</Popup>
          </Marker>
        )}

        {trip?.incidents?.map((incident, idx) => showIncident(incident) && (
          <Marker key={`incident-${idx}`} position={[incident.lat, incident.lon]} icon={incidentIcon(incident.category)}>
            <Popup>
              <div><strong>{incident.description || 'Traffic incident'}</strong></div>
              {incident.road && <div>{incident.road}</div>}
              {incident.delay > 0 && <div>Delay {Math.round(incident.delay / 60)} min</div>}
            </Popup>
          </Marker>
        ))}

        {trip?.weather?.map((point, idx) => point?.location && showPoint(point, idx) && (
          <Marker
            key={idx}
            position={[point.location.latitude, point.location.longitude]}
            eventHandlers={{ click: () => onSelect?.(idx) }}
            title={compass(point.winddirection) && `Wind from ${compass(point.winddirection)}, ${toMph(point.windspeed)}`}
            icon={L.divIcon({
              className: `weather-icon${selected === idx ? ' selected' : ''}`,
              iconSize: [34, 34],
              html: (weatherIcons[point.weathercode] || '❓') + (point.winddirection == null ? ''
                // Open-Meteo gives where the wind comes FROM; +180 points the arrow downwind
                : `<span class="wind-arrow" style="transform:rotate(${(point.winddirection + 180) % 360}deg)"><b>↑</b></span>`),
            })}
          >
            <Popup>
              <div><strong>
                <PointName
                  lat={point.location.latitude}
                  lon={point.location.longitude}
                  fallback={`Point ${idx + 1}`}
                />
              </strong></div>
              <div>{toF(point.temperature)} · Wind {toMph(point.windspeed)}{compass(point.winddirection) && ` from ${compass(point.winddirection)}`}</div>
              <div>Rain {mmToIn(point.rain)} · Snow {cmToIn(point.snowfall)}</div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

export default TripMap;
