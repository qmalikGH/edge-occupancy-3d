import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadManifest } from './data/manifest';
import { kpis, stateAt, statesAt, utilisationByFloor } from './data/occupancy';
import { makeTestOccupancy } from './data/testdata';
import type { DeskState, Manifest, View } from './data/types';
import { EdgeViewer } from './viewer/EdgeViewer';
import { STATE_COLOR, STATE_LABEL } from './viewer/EdgeScene';

const BASE = import.meta.env.BASE_URL;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const LEGEND: DeskState[] = ['free', 'used', 'noshow', 'walkin'];

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>({ mode: 'building' });
  const [day, setDay] = useState(2);
  const [slot, setSlot] = useState(3);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    loadManifest(`${BASE}manifest.json`).then(setManifest).catch((e: Error) => setError(e.message));
  }, []);

  // Placeholder data until the generator exists (roadmap step 2).
  const occupancy = useMemo(() => (manifest ? makeTestOccupancy(manifest) : null), [manifest]);
  const states = useMemo(() => (manifest && occupancy ? statesAt(occupancy, day, slot, manifest.places) : {}), [manifest, occupancy, day, slot]);
  const byFloor = useMemo(() => (manifest && occupancy ? utilisationByFloor(occupancy, day, slot, manifest) : new Map<number, number>()), [manifest, occupancy, day, slot]);
  const openLevel = view.mode === 'floor' ? view.level : undefined;
  const k = useMemo(() => (manifest && occupancy ? kpis(occupancy, day, slot, manifest, openLevel) : null), [manifest, occupancy, day, slot, openLevel]);

  const go = useCallback((v: View) => { setView(v); if (v.mode !== 'floor') setSelected(null); }, []);
  const back = useCallback(() => {
    if (selected) setSelected(null);
    else if (view.mode === 'floor') go({ mode: 'exploded' });
    else if (view.mode === 'exploded') go({ mode: 'building' });
  }, [selected, view, go]);

  useEffect(() => {
    const top = (manifest?.floors.length ?? 1) - 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') back();
      if (view.mode === 'floor' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const level = Math.max(0, Math.min(top, view.level + (e.key === 'ArrowUp' ? 1 : -1)));
        setSelected(null);
        setView({ mode: 'floor', level });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, back, manifest]);

  if (error) return <div className="splash">Could not start: {error}</div>;
  if (!manifest || !occupancy || !k) return <div className="splash">Loading…</div>;

  const place = selected ? manifest.places.find((p) => p.id === selected) : undefined;
  const floorInfo = openLevel !== undefined ? manifest.floors[openLevel] : undefined;
  const dayInfo = occupancy.days[day];
  const hint =
    view.mode === 'building' ? 'Click the building to pull the floors apart. Drag to rotate, scroll to zoom.'
    : view.mode === 'exploded' ? 'Click a floor to open it.'
    : 'Click a desk or room for details. Esc goes back, ↑ ↓ change floor.';

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Edge Occupancy 3D</h1>
          <p className="sub">Workplace occupancy in a model of The Edge, Amsterdam</p>
        </div>
        <div className="badge" title={manifest.note}>
          Simulated data · not affiliated with the building’s owner or tenants
        </div>
      </header>

      <main className="stage">
        <EdgeViewer
          modelUrl={`${BASE}edge.glb`}
          manifest={manifest}
          view={view}
          states={states}
          selected={selected}
          onViewRequest={go}
          onSelect={setSelected}
          onReady={() => setReady(true)}
          onError={setError}
        />
        {!ready && <div className="loading">Loading 3D model…</div>}

        <div className="crumbs">
          <button className={view.mode === 'building' ? 'on' : ''} onClick={() => go({ mode: 'building' })}>Building</button>
          <button className={view.mode === 'exploded' ? 'on' : ''} onClick={() => go({ mode: 'exploded' })}>Floors</button>
          {floorInfo && <span className="here">{floorInfo.name}</span>}
        </div>
        <div className="hint">{hint}</div>

        <div className="legend">
          {LEGEND.map((s) => (
            <span key={s}><i style={{ background: STATE_COLOR[s] }} />{STATE_LABEL[s]}</span>
          ))}
        </div>

        <div className="time">
          <div className="days">
            {occupancy.days.map((d, i) => (
              <button key={d.date} className={i === day ? 'on' : ''} onClick={() => setDay(i)}>{d.label}</button>
            ))}
          </div>
          <input
            type="range" min={0} max={occupancy.slots.length - 1} value={slot}
            onChange={(e) => setSlot(Number(e.target.value))} aria-label="Time of day"
          />
          <span className="clock">{dayInfo?.label} {occupancy.slots[slot]}</span>
        </div>
      </main>

      <aside className="side">
        <section>
          <h2>{floorInfo ? floorInfo.name : 'Whole building'}</h2>
          <p className="muted">{floorInfo ? `${floorInfo.use} · ${k.desks} desks` : `${manifest.floors.length} floors · ${k.desks} desks`}</p>
          <div className="kpis">
            <div><b>{pct(k.utilisation)}</b><span>Utilisation</span></div>
            <div><b>{pct(k.bookingRate)}</b><span>Booking rate</span></div>
            <div><b>{pct(k.noShowRate)}</b><span>No-show rate</span></div>
            <div><b>{pct(k.peak)}</b><span>Peak today, {k.peakSlot}</span></div>
          </div>
        </section>

        {place ? (
          <section>
            <h2>{place.kind === 'desk' ? 'Desk' : 'Room'} {place.id}</h2>
            <p className="muted">
              {manifest.floors[place.floor]?.name} · wing {place.wing} · zone {place.zone}
              {place.seats ? ` · ${place.seats} seats` : ''}
            </p>
            <p className="state"><i style={{ background: STATE_COLOR[states[place.id] ?? 'unknown'] }} />{STATE_LABEL[states[place.id] ?? 'unknown']}</p>
            <div className="strip" aria-label="Day timeline">
              {occupancy.slots.map((label, i) => {
                const s = stateAt(occupancy, day, i, place.id);
                return <span key={label} className={i === slot ? 'now' : ''} style={{ background: STATE_COLOR[s] }} title={`${label} · ${STATE_LABEL[s]}`} />;
              })}
            </div>
            <div className="strip-labels"><span>{occupancy.slots[0]}</span><span>{occupancy.slots[occupancy.slots.length - 1]}</span></div>
            <button className="link" onClick={() => setSelected(null)}>Close</button>
          </section>
        ) : (
          <section className="grow">
            <h2>Floors</h2>
            <ul className="floors">
              {[...manifest.floors].reverse().map((f) => {
                const u = byFloor.get(f.level);
                return (
                  <li key={f.level}>
                    <button className={openLevel === f.level ? 'on' : ''} onClick={() => { setSelected(null); setView({ mode: 'floor', level: f.level }); }}>
                      <span className="name">{f.name}</span>
                      <span className="bar"><i style={{ width: u !== undefined ? pct(u) : 0 }} /></span>
                      <span className="val">{u !== undefined ? pct(u) : '–'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <footer>
          Building outline: © 3DBAG by tudelft3d and 3DGI (CC BY 4.0). Surroundings: © OpenStreetMap contributors (ODbL).
          Interior layout, desk numbers and all occupancy values are invented.
        </footer>
      </aside>
    </div>
  );
}
