import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { closureAt } from './data/actions';
import { outsideAt } from './data/weather';
import { cleaningAt, type DayDeriver, slotLabel } from './data/derive';
import { type DisturbanceId, disturbanceOn, isOut } from './data/disturbances';
import { FLOOR_BUFFER, floorDemand, floorPlanForDay, officeFloors } from './data/floorsNeeded';
import { loadManifest } from './data/manifest';
import { loadDisturbed, loadOccupancy, loadRunFiles, type RunFiles } from './data/load';
import { activityByFloor, kpis, reportSlot, stateAt, statesAt, utilisationByFloor } from './data/occupancy';
import type { DisturbedRecordings } from './data/recordings';
import type { DeskState, Manifest, Occupancy, TeamInfo, View, Wing } from './data/types';
import { AiDecisions } from './ui/AiDecisions';
import { CalculationPanel } from './ui/CalculationPanel';
import { DisturbancePicker, Reactions } from './ui/Disturbance';
import { FloorList, floorMark, type WeekDayPlan } from './ui/FloorList';
import { aiHeadline, comfortText, degrees, everyDayText, fmtDate, pct } from './ui/format';
import { RunComparison } from './ui/RunComparison';
import { type Shows, ShowsSwitch, TemperatureScale } from './ui/Temperature';
import { useRuns } from './useRuns';
import { EdgeViewer, type ViewerProblem } from './viewer/EdgeViewer';
import { STATE_COLOR, STATE_LABEL } from './viewer/EdgeScene';
import type { FloorLabel } from './viewer/labels';
import { daylight, sunPosition } from './viewer/sun';

const BASE = import.meta.env.BASE_URL;
const LEGEND: DeskState[] = ['free', 'used', 'noshow', 'walkin'];
const WING_NAME: Record<Wing, string> = { W: 'west', S: 'south', E: 'east' };
const DAY_MINUTES = 24 * 60;
/** First view: a weekday evening at 21:30, when the lit building looks best. */
const START_MINUTE = 21 * 60 + 30;
/** Time-lapse: minutes of simulated time per tick (faster at night) and tick length in ms. */
const PLAY_TICK = 100;
const playStep = (minute: number) => (minute < 6 * 60 || minute >= 22 * 60 ? 15 : 5);
/** Cleaning lights a floor about as much as a half-full office. */
const CLEANING_LIGHT = 0.5;

/** Sunrise and sunset (sun's upper edge at the horizon) for a date, in minutes. */
function sunTimes(date: string): { rise: number; set: number } {
  let rise = NaN, set = NaN;
  for (let m = 0; m < DAY_MINUTES; m++) {
    const up = sunPosition(date, m).elevation > -0.833;
    if (up && Number.isNaN(rise)) rise = m;
    if (up) set = m + 1;
  }
  return { rise, set };
}

/** Day indices grouped by calendar week (the file lists Monday to Friday in order). */
function groupWeeks(occ: Occupancy): number[][] {
  const weeks = new Map<string, number[]>();
  occ.days.forEach((d, i) => {
    const t = new Date(`${d.date}T00:00:00Z`);
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    weeks.set(monday, [...(weeks.get(monday) ?? []), i]);
  });
  return [...weeks.values()];
}

/** A typical day to start with: the first ordinary Tuesday. */
function defaultDay(occ: Occupancy): number {
  const i = occ.days.findIndex((d) => d.label === 'Tue' && !d.closed && !d.note);
  return i >= 0 ? i : Math.max(0, occ.days.findIndex((d) => !d.closed));
}

/** While loading and after an error: the notice, the way back and the legal links are there, too. */
const Splash = ({ text }: { text: string }) => (
  <div className="splash">
    <p>{text}</p>
    <nav className="splash-legal">Simulated data · <a href="./">← The building you can change</a> · <LegalLinks /></nav>
  </div>
);

/** Links to legal.html; on every screen, including loading and errors, so they are always reachable. */
function LegalLinks() {
  return (
    <>
      <a href="legal.html#imprint">Legal notice</a> · <a href="legal.html#privacy">Privacy</a>
    </>
  );
}

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  /** The data as loaded, and a deriver for days recalculated with actions. */
  const [loaded, setLoaded] = useState<{ occupancy: Occupancy; deriveDay: DayDeriver } | null>(null);
  /** The recorded AI runs and the figures over all days; the app works without them. */
  const [runFiles, setRunFiles] = useState<RunFiles>({ recordings: null, figures: null, energy: null });
  /** What goes wrong, on every day the visitor looks at; null: nothing. Comes into force once its recordings are there. */
  const [pickedDisturbance, setPickedDisturbance] = useState<DisturbanceId | null>(null);
  const [disturbanceId, setDisturbanceId] = useState<DisturbanceId | null>(null);
  const lastPick = useRef<DisturbanceId | null>(null);
  /** The AI's recordings per disturbance, loaded when it is picked; null: missing or damaged. */
  const [disturbedRuns, setDisturbedRuns] = useState<Partial<Record<DisturbanceId, DisturbedRecordings | null>>>({});
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  /** Set when the 3D view cannot run; the rest of the app keeps working. */
  const [viewerProblem, setViewerProblem] = useState<ViewerProblem | null>(null);
  const [view, setView] = useState<View>({ mode: 'building' });
  const [day, setDay] = useState(0);
  const [minute, setMinute] = useState(START_MINUTE);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  /** What the colours show: how the desks are used, or how warm it is (src/data/climate.ts). */
  const [shows, setShows] = useState<Shows>('occupancy');
  const warmth = shows === 'temperature';
  /** "How this is calculated" replaces the side panel's content while open. */
  const [explaining, setExplaining] = useState(false);
  const explainButton = useRef<HTMLButtonElement>(null);
  const focusExplainButton = useRef(false);
  // How far the legend and time panel reach into the 3D view from below (on phones they sit below it: 0).
  // The 3D view frames the island above that.
  const [dockHeight, setDockHeight] = useState(0);
  const dockObserver = useRef<ResizeObserver | null>(null);
  const dockRef = useCallback((el: HTMLDivElement | null) => {
    dockObserver.current?.disconnect();
    if (!el) return;
    const measure = () => {
      const viewer = el.parentElement?.querySelector('.viewer')?.getBoundingClientRect();
      const dock = el.getBoundingClientRect();
      setDockHeight(viewer ? Math.max(0, Math.round(viewer.bottom - dock.top)) : 0);
    };
    dockObserver.current = new ResizeObserver(measure);
    dockObserver.current.observe(el);
    if (el.parentElement) dockObserver.current.observe(el.parentElement);
    measure();
  }, []);

  useEffect(() => {
    loadManifest(`${BASE}manifest.json`)
      .then(async (m) => {
        const o = await loadOccupancy(`${BASE}data/`, m);
        return [m, o, await loadRunFiles(BASE, o.occupancy)] as const;
      })
      .then(([m, o, files]) => {
        setRunFiles(files);
        setManifest(m);
        setLoaded(o);
        setDay(defaultDay(o.occupancy));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  // The data as loaded, and the calendar.
  const baseline = loaded?.occupancy ?? null;
  const weeks = useMemo(() => (baseline ? groupWeeks(baseline) : []), [baseline]);
  // About the days as they are, whatever is picked below.
  const headline = useMemo(() => (runFiles.recordings && runFiles.figures ? aiHeadline(runFiles.figures.days, runFiles.recordings.days) : null), [runFiles]);

  // Floors needed (src/data/floorsNeeded.ts): calculated for the days of the selected week only, on the loaded data.
  const office = useMemo(() => (baseline ? officeFloors(baseline) : []), [baseline]);
  const weekOf = useMemo(() => weeks.find((w) => w.includes(day)) ?? [], [weeks, day]);
  const weekPlans = useMemo((): WeekDayPlan[] => {
    if (!manifest || !baseline) return [];
    return weekOf.flatMap((i) => {
      const d = baseline.days[i];
      if (!d) return [];
      const w: WeekDayPlan = { index: i, label: d.label, date: d.date, plan: floorPlanForDay(baseline, i, manifest) };
      if (d.closed) w.closed = d.closed;
      return [w];
    });
  }, [manifest, baseline, weekOf]);
  const plan = weekPlans.find((w) => w.index === day)?.plan ?? null;

  // What goes wrong on the selected day, and the AI's recordings for it.
  const disturbance = useMemo(
    () => (baseline && disturbanceId && !baseline.days[day]?.closed ? disturbanceOn(disturbanceId, floorDemand(baseline, baseline.days[day]?.date ?? '', office)) : null),
    [baseline, disturbanceId, day, office],
  );
  const ai = disturbanceId ? (disturbedRuns[disturbanceId] ?? null) : runFiles.recordings;
  const pickDisturbance = useCallback(async (id: DisturbanceId | null) => {
    setPickedDisturbance(id);
    lastPick.current = id;
    // First the recordings, then everything switches at once. A failed download is tried again with the next pick.
    const { recordings } = runFiles;
    if (id && recordings && baseline && !disturbedRuns[id]) {
      const loaded = await loadDisturbed(BASE, id, recordings, baseline);
      setDisturbedRuns((x) => ({ ...x, [id]: loaded }));
      if (lastPick.current !== id) return;
    }
    setDisturbanceId(id);
    // To the minute it can be seen; at 21:30, when the app starts, nothing of it is left.
    if (id) setMinute(disturbanceOn(id, []).visibleFrom);
  }, [runFiles, baseline, disturbedRuns]);

  // Who runs the building: the runs of the selected day. Everything below reads `occupancy`, in which the selected day
  // is the shown run's (src/useRuns.ts). "Floors needed" above stays the morning plan of the unchanged day.
  const {
    occupancy, runs, shown, evening, reactions, recordings, recording, yours, climate, choose, chooseRecording, act, reset,
  } = useRuns(manifest, loaded, ai, day, plan, office, disturbance);

  // The data has half-hour slots; the clock (and the sun) move in minutes.
  const slot = occupancy
    ? Math.max(0, Math.min(occupancy.slots.length - 1, Math.floor((minute - (occupancy.slotStarts[0] ?? 0)) / occupancy.slotMinutes)))
    : 0;

  // Time-lapse: run the clock, then continue with the next open day.
  const clock = useRef({ day, minute });
  clock.current = { day, minute };
  useEffect(() => {
    if (!playing || !occupancy) return;
    const id = window.setInterval(() => {
      const { day: d, minute: m } = clock.current;
      const next = m + playStep(m);
      if (next < DAY_MINUTES) { setMinute(next); return; }
      const nextDay = occupancy.days.findIndex((x, i) => i > d && !x.closed);
      if (nextDay < 0) { setPlaying(false); return; }
      setDay(nextDay);
      setMinute(0);
    }, PLAY_TICK);
    return () => window.clearInterval(id);
  }, [playing, occupancy]);

  const date = occupancy?.days[day]?.date ?? '2026-04-07';
  const light = useMemo(() => daylight(sunPosition(date, minute)), [date, minute]);
  const sun = useMemo(() => sunTimes(date), [date]);
  const floorLights = useMemo(() => {
    if (!manifest || !occupancy) return new Map<number, number>();
    const lights = activityByFloor(occupancy, day, slot, manifest);
    for (const f of cleaningAt(occupancy.cleaning[day] ?? [], minute)) {
      if (!isOut(disturbance?.outage, f, minute)) lights.set(f, Math.max(lights.get(f) ?? 0, CLEANING_LIGHT)); // no power, no light
    }
    return lights;
  }, [manifest, occupancy, day, slot, minute, disturbance]);

  const teams = useMemo(() => new Map<string, TeamInfo>((occupancy?.teams ?? []).map((t) => [t.id, t])), [occupancy]);
  const states = useMemo(() => (manifest && occupancy ? statesAt(occupancy, day, slot, manifest.places) : {}), [manifest, occupancy, day, slot]);
  // The side panel reports on the selected half hour, or on the building's busiest one of the day while nobody is in
  // (see reportSlot). With a floor open, "Peak today" is that floor's peak and can fall on another half hour.
  const report = useMemo(() => (manifest && occupancy ? reportSlot(occupancy, day, slot, manifest) : { slot, busiest: false }), [manifest, occupancy, day, slot]);
  const byFloor = useMemo(() => (manifest && occupancy ? utilisationByFloor(occupancy, day, report.slot, manifest) : new Map<number, number>()), [manifest, occupancy, day, report.slot]);
  const openLevel = view.mode === 'floor' ? view.level : undefined;
  // Next to the 3D view the side panel scrolls by itself, and the runs and the AI's decisions come first: bring the floor
  // or desk that was just opened into view. On phones the page scrolls; there the 3D view stays where it is.
  const details = useRef<HTMLElement>(null);
  useEffect(() => {
    if ((openLevel !== undefined || selected) && window.matchMedia('(min-width: 861px)').matches) details.current?.scrollIntoView({ block: 'nearest' });
  }, [openLevel, selected]);
  const k = useMemo(() => (manifest && occupancy ? kpis(occupancy, day, report.slot, manifest, openLevel) : null), [manifest, occupancy, day, report.slot, openLevel]);

  // What the shown run's closures did to the selected day.
  const changes = occupancy?.days[day]?.changes;
  const closures = useMemo(() => changes?.closures ?? [], [changes]);
  // Floors closed at the shown time (3D: dark windows) and at the time the floor list reports on.
  const closedNow = useMemo(() => new Set(closures.filter((c) => c.from <= minute && minute < c.to).map((c) => c.floor)), [closures, minute]);
  const listMinute = report.busiest && !warmth && occupancy ? (occupancy.slotStarts[report.slot] ?? minute) : minute;
  const closedFrom = useMemo(() => new Map(closures.filter((c) => c.from <= listMinute && listMinute < c.to).map((c) => [c.floor, c.from])), [closures, listMinute]);
  // The failed floor, while it is out of order at the same two times.
  const outage = disturbance?.outage ?? null;
  const outAt = (m: number) => (outage && isOut(outage, outage.floor, m) ? outage.floor : null);
  const outInList = outAt(listMinute);
  // Close and reopen act from the start of the shown half hour, so the desk colours (half-hour states), the floor list,
  // the labels and the button always agree. The simulation itself takes any minute.
  const actMinute = occupancy?.slotStarts[slot] ?? minute;

  // The shown run's temperatures at the time on the clock: one per wing (3D) and the mean per floor (labels and list).
  const climateDay = runs.find((r) => r.id === shown)?.climate ?? null;
  const floorCelsius = useMemo(() => (warmth && climate && climateDay ? climate.floorsAt(climateDay, minute) : new Map<number, number>()), [warmth, climate, climateDay, minute]);
  const wingCelsius = useMemo(() => (warmth && climate && climateDay ? climate.temperaturesAt(climateDay, minute) : null), [warmth, climate, climateDay, minute]);
  const weather = climate?.weather.get(date);

  // Labels in the exploded view: the same names, values and marks as the floor list.
  const floorLabels = useMemo((): FloorLabel[] => (manifest?.floors ?? []).map((f) => {
    const u = byFloor.get(f.level), celsius = floorCelsius.get(f.level);
    const note = f.level === outInList ? 'out of order' : closedFrom.has(f.level) ? 'closed' : '';
    const value = warmth ? [note, celsius !== undefined ? degrees(celsius) : '–'].filter(Boolean).join(' · ') : note || (u !== undefined ? pct(u) : '–');
    return { level: f.level, name: f.name, value, mark: warmth ? null : floorMark(f.level, plan, office) };
  }), [manifest, byFloor, plan, office, closedFrom, outInList, warmth, floorCelsius]);
  // Bookings nobody used all day, for the same desks as the four tiles (whole building or the open floor).
  // Always from the unchanged day: the counts are per desk, and a moved booking covers two desks.
  const wholeDay = useMemo(() => {
    const counts = baseline?.days[day]?.floorCounts?.filter((c) => openLevel === undefined || c.floor === openLevel);
    if (!counts) return null;
    return {
      unused: counts.reduce((s, c) => s + c.bookedUnused, 0),
      basis: counts.reduce((s, c) => s + c.booked - c.bookedNoData, 0),
    };
  }, [baseline, day, openLevel]);

  const openExplanation = useCallback(() => setExplaining(true), []);
  const closeExplanation = useCallback(() => {
    focusExplainButton.current = true;
    setExplaining(false);
  }, []);
  // Focus goes back to the button that opened the explanation (it is a new element once the list is back).
  useEffect(() => {
    if (explaining || !focusExplainButton.current) return;
    focusExplainButton.current = false;
    explainButton.current?.focus();
  }, [explaining]);
  const select = useCallback((id: string | null) => {
    setSelected(id);
    if (id) setExplaining(false);
  }, []);

  const go = useCallback((v: View) => { setView(v); if (v.mode !== 'floor') setSelected(null); }, []);
  const back = useCallback(() => {
    if (explaining) closeExplanation();
    else if (selected) setSelected(null);
    else if (view.mode === 'floor') go({ mode: 'exploded' });
    else if (view.mode === 'exploded') go({ mode: 'building' });
  }, [explaining, closeExplanation, selected, view, go]);

  useEffect(() => {
    const top = (manifest?.floors.length ?? 1) - 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') back();
      // In the select box "What goes wrong?" the arrow keys change the choice.
      if (view.mode === 'floor' && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault();
        const level = Math.max(0, Math.min(top, view.level + (e.key === 'ArrowUp' ? 1 : -1)));
        setSelected(null);
        setView({ mode: 'floor', level });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, back, manifest]);

  if (error) return <Splash text={`Could not start: ${error}`} />;
  if (!manifest || !occupancy || !k) return <Splash text="Loading…" />;

  const place = selected ? manifest.places.find((p) => p.id === selected) : undefined;
  const team = place?.kind === 'desk' ? teams.get(`${place.floor}-${place.zone}`) : undefined;
  // Moves from or to the selected desk in the shown run, in time order.
  const deskMoves = place ? (changes?.moves ?? []).filter((m) => m.from === place.id || m.to === place.id) : [];
  const additional = place ? (changes?.firstDesks ?? []).filter((d) => d.to === place.id) : [];
  const floorInfo = openLevel !== undefined ? manifest.floors[openLevel] : undefined;
  const dayInfo = occupancy.days[day];
  const dayLabel = dayInfo ? `${dayInfo.label} ${fmtDate(dayInfo.date)}` : '';
  const weekIdx = Math.max(0, weeks.findIndex((w) => w.includes(day)));
  const week = weeks[weekIdx] ?? [];
  const goWeek = (delta: number) => {
    const target = weeks[weekIdx + delta];
    if (!target) return;
    // Same weekday if the building is open, otherwise the nearest open day of that week.
    const pos = week.indexOf(day);
    const open = target.filter((i) => !occupancy.days[i]?.closed);
    const same = target[pos];
    const next = same !== undefined && !occupancy.days[same]?.closed ? same : open.sort((a, b) => Math.abs(target.indexOf(a) - pos) - Math.abs(target.indexOf(b) - pos))[0];
    if (next !== undefined) setDay(next);
  };
  const reportLabel = occupancy.slots[report.slot] ?? '';
  const showReportSlot = () => {
    setPlaying(false);
    setMinute(occupancy.slotStarts[report.slot] ?? minute);
  };
  const firstDay = occupancy.days[week[0] ?? 0];
  const lastDay = occupancy.days[week[week.length - 1] ?? 0];
  const hint =
    view.mode === 'building' ? 'Click the building to pull the floors apart. Drag to rotate, scroll to zoom.'
    : view.mode === 'exploded' ? 'Click a floor to open it.'
    : 'Click a desk or room for details. Esc goes back, ↑ ↓ change floor.';

  return (
    <div className="app">
      <header className="top">
        <div className="top-row">
          <div>
            <h1>Edge Occupancy 3D</h1>
            <p className="sub">Workplace occupancy in a model of The Edge, Amsterdam</p>
          </div>
          <a className="back" href="./">← The building you can change</a>
          <div className="badge" title={manifest.note}>
            Simulated data · not affiliated with the building’s owner or tenants
          </div>
        </div>
        {headline && <p className="headline">{headline}</p>}
      </header>

      <main className="stage">
        <EdgeViewer
          modelUrl={`${BASE}edge.glb`}
          stillUrl={`${BASE}og-image.jpg`}
          manifest={manifest}
          view={view}
          states={states}
          temperatures={wingCelsius}
          selected={selected}
          daylight={light}
          floorLights={floorLights}
          closedFloors={closedNow}
          floorLabels={floorLabels}
          insetBottom={dockHeight}
          onViewRequest={go}
          onSelect={select}
          onReady={() => setReady(true)}
          onError={setError}
          onUnavailable={setViewerProblem}
        />
        {!ready && !viewerProblem && <div className="loading">Loading 3D model…</div>}

        {!viewerProblem && (
          <>
            <div className="crumbs">
              <button className={view.mode === 'building' ? 'on' : ''} onClick={() => go({ mode: 'building' })}>Building</button>
              <button className={view.mode === 'exploded' ? 'on' : ''} onClick={() => go({ mode: 'exploded' })}>Floors</button>
              {floorInfo && <span className="here">{floorInfo.name}</span>}
            </div>
            <div className="hint">{hint}</div>
          </>
        )}

        <div className="dock" ref={dockRef}>
          <div className="dock-top">
            <ShowsSwitch shows={shows} onChange={setShows} />
            {warmth ? <TemperatureScale /> : !viewerProblem && (
              <div className="legend">
                {(closures.length > 0 ? [...LEGEND, 'closed' as const] : LEGEND).map((s) => (
                  <span key={s}><i style={{ background: STATE_COLOR[s] }} />{STATE_LABEL[s]}</span>
                ))}
              </div>
            )}
          </div>

          <div className="time">
            <div className="row">
              <div className="week">
                <button onClick={() => goWeek(-1)} disabled={weekIdx === 0} aria-label="Previous week">‹</button>
                <span>
                  Week {weekIdx + 1} of {weeks.length}
                  <small>{firstDay && lastDay ? `${fmtDate(firstDay.date)} – ${fmtDate(lastDay.date)}` : ''}</small>
                </span>
                <button onClick={() => goWeek(1)} disabled={weekIdx >= weeks.length - 1} aria-label="Next week">›</button>
              </div>
              <div className="days">
                {week.map((i) => {
                  const d = occupancy.days[i];
                  if (!d) return null;
                  const title = d.closed ? `${fmtDate(d.date)}: closed – ${d.closed}` : d.note ? `${fmtDate(d.date)}: ${d.note}` : fmtDate(d.date);
                  return (
                    <button
                      key={d.date}
                      className={[i === day ? 'on' : '', d.closed ? 'closed' : '', d.note ? 'special' : ''].join(' ').trim()}
                      disabled={!!d.closed}
                      onClick={() => setDay(i)}
                      title={title}
                    >
                      {d.label} <small>{Number(d.date.slice(8))}</small>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="row">
              <button
                className={`play${playing ? ' on' : ''}`}
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'Pause time-lapse' : 'Play time-lapse'}
                title={playing ? 'Pause' : 'Play the day as a time-lapse'}
              >
                {playing ? '❚❚' : '▶'}
              </button>
              <input
                type="range" min={0} max={DAY_MINUTES - 10} step={10} value={minute}
                onChange={(e) => setMinute(Number(e.target.value))} aria-label="Time of day"
              />
              <span className="clock">{dayLabel} · {slotLabel(minute)}</span>
            </div>
            <div className="daynote">
              {dayInfo?.note ? `${dayInfo.note} · ` : ''}
              Sunrise {slotLabel(sun.rise)} · Sunset {slotLabel(sun.set)}
              {light.night >= 0.9 ? ' · night' : light.night > 0 ? (minute < 12 * 60 ? ' · dawn' : ' · dusk') : ''}
              {weather && ` · simulated weather: ${Math.round(outsideAt(weather, minute))}°`}
            </div>
          </div>
        </div>
      </main>

      <aside className="side">
        <div className="side-body">
          <DisturbancePicker dayLabel={dayLabel} picked={pickedDisturbance} disturbance={disturbance} onPick={(id) => void pickDisturbance(id)} />
          <RunComparison
            dayLabel={dayLabel}
            runs={runs}
            shown={shown}
            yours={yours}
            slots={occupancy.slots}
            ai={ai}
            recordings={recordings}
            recording={recording}
            allDays={(disturbanceId ? runFiles.figures?.disturbances[disturbanceId] : runFiles.figures?.days) ?? null}
            energy={runFiles.energy?.cases[disturbanceId ?? 'none'] ?? null}
            date={date}
            everyDay={disturbance && everyDayText(disturbance)}
            onChoose={choose}
            onRecording={chooseRecording}
            onReset={reset}
          >
            {disturbance && (
              <Reactions disturbance={disturbance} runs={runs} rule={reactions} answers={recordings[recording - 1]?.answers ?? null} recording={recording} />
            )}
          </RunComparison>
          {shown === 'ai' && recordings[recording - 1] && !explaining && (
            <AiDecisions
              dayLabel={dayLabel}
              answers={recordings[recording - 1]?.answers ?? []}
              recording={recording}
              count={recordings.length}
              minute={minute}
              reports={disturbance?.reports ?? []}
              onMinute={setMinute}
            />
          )}
          {explaining ? (
            <CalculationPanel
              dayLabel={dayLabel}
              plan={plan}
              buffer={FLOOR_BUFFER}
              office={office}
              alwaysOpen={manifest.floors.filter((f) => !office.includes(f.level)).map((f) => f.name)}
              scope={floorInfo ? floorInfo.name : 'Whole building'}
              k={k}
              reportLabel={reportLabel}
              busiest={report.busiest}
              clockLabel={slotLabel(minute)}
              wholeDay={wholeDay}
              runs={runs}
              shown={shown}
              evening={evening}
              disturbance={disturbance}
              reactions={reactions}
              ai={ai}
              recording={recording}
              allDays={!!runFiles.figures}
              weather={weather}
              energyDays={runFiles.energy ? Object.keys(runFiles.energy.cases.none).length : null}
              yours={yours}
              slots={occupancy.slots}
              onClose={closeExplanation}
            />
          ) : (
            <>
              <section ref={place ? undefined : details}>
                <h2>{floorInfo ? floorInfo.name : 'Whole building'}</h2>
                <p className="muted">{floorInfo ? `${floorInfo.use} · ${k.desks} desks` : `${manifest.floors.length} floors · ${k.desks} desks`}</p>
                {floorInfo && office.includes(floorInfo.level) && (outAt(actMinute) === floorInfo.level ? (
                  <p className="out-of-order">
                    Out of order {outage && outage.to < DAY_MINUTES ? `until ${slotLabel(outage.to)}` : `from ${slotLabel(outage?.from ?? 0)}`}. It cannot be opened.
                  </p>
                ) : (
                  closureAt(closures, floorInfo.level, actMinute)
                    ? <button className="floor-action" onClick={() => act({ kind: 'open', floor: floorInfo.level, minute: actMinute })}>Reopen from {slotLabel(actMinute)}</button>
                    : <button className="floor-action" onClick={() => act({ kind: 'close', floor: floorInfo.level, minute: actMinute })}>Close this floor from {slotLabel(actMinute)}</button>
                ))}
                {warmth && floorInfo && (
                  <p className="comfort">
                    {wingCelsius?.some((w) => w.floor === floorInfo.level)
                      ? `At ${slotLabel(minute)}: ${wingCelsius.filter((w) => w.floor === floorInfo.level).map((w) => `${WING_NAME[w.wing]} wing ${degrees(w.celsius)}`).join(', ')}`
                      : 'No temperature is calculated for this floor. It is the same in every run.'}
                  </p>
                )}
                {report.busiest && (
                  <p className="note">
                    No desk is booked or used at {slotLabel(minute)}. The figures are for {reportLabel}, when the building is
                    busiest. <button className="link" onClick={showReportSlot}>Show {reportLabel}</button>
                  </p>
                )}
                <div className="kpis">
                  <div><b>{pct(k.utilisation)}</b><span>Utilisation</span></div>
                  <div><b>{pct(k.bookingRate)}</b><span>Booking rate</span></div>
                  <div><b>{pct(k.noShowRate)}</b><span>No-show rate</span></div>
                  <div><b>{pct(k.peak)}</b><span>Peak today{k.peak > 0 && `, ${k.peakSlot}`}</span></div>
                </div>
              </section>

              {place ? (
                <section ref={details}>
                  <h2>{place.kind === 'desk' ? 'Desk' : 'Room'} {place.id}</h2>
                  <p className="muted">
                    {manifest.floors[place.floor]?.name} · wing {place.wing} · zone {place.zone}
                    {place.seats ? ` · ${place.seats} seats` : ''}
                  </p>
                  {place.kind === 'desk' && (
                    <p className="muted">
                      {team
                        ? `Team ${team.id}: ${team.people} people share ${team.desks} desks · team day${team.anchorDays.length > 1 ? 's' : ''} ${team.anchorDays.join(', ')}`
                        : 'Guest desk, no fixed team'}
                    </p>
                  )}
                  {deskMoves.map((m, i) => (
                    <p key={i} className="muted move">
                      {m.from === place.id
                        ? (m.to ? `${slotLabel(m.minute)}: moved to ${m.to}` : `${slotLabel(m.minute)}: no free desk, went home`)
                        : `From ${slotLabel(m.minute)}: somebody from ${m.from}`}
                    </p>
                  ))}
                  {additional.map((d) => <p key={d.person_id} className="muted move">From {slotLabel(d.minute)}: one of the additional people</p>)}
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
                <FloorList
                  floors={manifest.floors}
                  byFloor={byFloor}
                  closedFrom={closedFrom}
                  out={outInList}
                  heading={warmth ? `Floors at ${slotLabel(minute)}` : report.busiest ? `Floors at ${reportLabel}` : 'Floors'}
                  temperature={warmth ? { byFloor: floorCelsius, comfort: climateDay ? comfortText(climateDay) : '' } : null}
                  openLevel={openLevel}
                  day={day}
                  plan={plan}
                  office={office}
                  week={weekPlans}
                  onSelectDay={setDay}
                  onOpenFloor={(level) => { setSelected(null); setView({ mode: 'floor', level }); }}
                  onExplain={openExplanation}
                  explainRef={explainButton}
                />
              )}
            </>
          )}
        </div>

        <footer>
          Building outlines and heights: © <a href="https://docs.3dbag.nl/en/copyright">3DBAG by tudelft3d and 3DGI</a>{' '}
          (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>), simplified. Roads, rail, water and green
          areas: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL).
          Interior layout, desk numbers and all occupancy, weather, temperature and energy values are invented.
          <span className="credit">
            Built by <a href="https://github.com/qmalikGH" rel="author">qmalikGH</a> · <LegalLinks />
          </span>
        </footer>
      </aside>
    </div>
  );
}
