/**
 * The runs of the selected day (src/data/runs.ts) and the one the app shows: all floors open, the fixed rule, a recorded
 * run of the AI operator, and "Yours" once the visitor closed or reopened a floor. With a disturbance (disturbances.ts) it
 * happens in every run. Each run comes with its climate (climate.ts, roadmap step 9). Own changes are kept per date and disturbance, in memory, until Reset or a reload. Only the
 * selected day is recalculated; every other day stays as loaded.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FloorAction } from './data/actions';
import { type ClimateDay, type ClimateModel, createClimateModel } from './data/climate';
import type { DayDeriver } from './data/derive';
import { type Disturbance, openActions, withOutage } from './data/disturbances';
import type { FloorPlan } from './data/floorsNeeded';
import { type Recording, recordingActions, type Recordings } from './data/recordings';
import {
  actOnRun, type BaseActions, type BaseRun, chooseRecording, chooseRun, dayKey, type OwnChange, ownChanges, type Reaction, resetRun, type RunFigures, runFigures, type RunId,
  ruleRun, settleRun, shownRun, START, yoursActions,
} from './data/runs';
import type { Manifest, Occupancy, OccupancyDay } from './data/types';
import { createWhatIf } from './data/whatIf';

export interface Run {
  id: RunId;
  actions: readonly FloorAction[];
  /** The day as it goes in this run. */
  day: OccupancyDay;
  /** Null on a day the building is closed. */
  figures: RunFigures | null;
  /** Temperature and electricity. Null on a day the building is closed. */
  climate: ClimateDay | null;
}

/** What the visitor changed on the selected day, and on which run. */
export interface Yours {
  base: BaseRun;
  recording: number;
  changes: OwnChange[];
}

export interface Runs {
  /** The loaded data with the selected day as the shown run has it. */
  occupancy: Occupancy | null;
  /** The runs of the selected day: all open, fixed rule, the AI if there are recordings, and "Yours" if there is one. */
  runs: Run[];
  /** "open" when the picked run is the AI's and there is no recording (yet). */
  shown: RunId;
  /** What the fixed rule worked out for 18:00. Null on a day the building is closed. */
  evening: FloorPlan | null;
  /** What the fixed rule did about the disturbance. */
  reactions: readonly Reaction[];
  /** The AI recordings of the selected day (empty without recordings) and the one in the "AI" column (1, 2, …). */
  recordings: readonly Recording[];
  recording: number;
  yours: Yours | null;
  /** The climate model behind every run's `climate`. */
  climate: ClimateModel | null;
  choose: (id: RunId) => void;
  /** Pick an AI recording and show it. */
  chooseRecording: (recording: number) => void;
  /** Close or reopen a floor, on the run shown. */
  act: (action: FloorAction) => void;
  /** Drop the visitor's changes of the selected day and show the run they were built on. */
  reset: () => void;
}

const NONE: readonly Recording[] = [];
const NO_REACTION: readonly Reaction[] = [];

export function useRuns(
  manifest: Manifest | null, loaded: { occupancy: Occupancy; deriveDay: DayDeriver } | null, ai: Recordings | null, dayIndex: number,
  plan: FloorPlan | null, office: readonly number[], disturbance: Disturbance | null,
): Runs {
  const [state, setState] = useState(START);
  const baseline = loaded?.occupancy ?? null;
  const day = baseline?.days[dayIndex];
  const date = day?.date ?? '';
  const key = dayKey(date, disturbance);
  const own = state.ownByDate.get(key);
  useEffect(() => setState((s) => settleRun(s, key)), [state, key]);

  const climate = useMemo(() => (manifest && baseline ? createClimateModel(manifest, office, baseline.places) : null), [manifest, baseline, office]);
  const whatIf = useMemo(() => (manifest && loaded ? createWhatIf(manifest, loaded.deriveDay) : null), [manifest, loaded]);
  const rule = useMemo(
    () => (plan && whatIf && date ? ruleRun(plan, office, (actions, minute) => whatIf.snapshot(date, actions, minute, disturbance), disturbance) : null),
    [plan, office, whatIf, date, disturbance],
  );
  const recordings = ai?.days[date] ?? NONE;
  const baseActions = useMemo((): BaseActions => {
    const outage = disturbance?.outage;
    const open = openActions(outage);
    const recorded = recordings.map((r) => withOutage(recordingActions(r), outage));
    return (base, recording) => (base === 'rule' ? rule?.actions : base === 'ai' ? recorded[recording - 1] : open) ?? [];
  }, [rule, recordings, disturbance]);
  const ownActions = useMemo(() => (own ? yoursActions(own, baseActions, office) : null), [own, baseActions, office]);
  const runs = useMemo((): Run[] => {
    if (!manifest || !baseline || !whatIf || !climate || !day) return [];
    const run = (id: RunId, actions: readonly FloorAction[]): Run => {
      const result = whatIf.recalculate(day, actions, disturbance);
      return {
        id, actions, day: result, figures: runFigures(result, baseline, manifest, office),
        climate: result.states
          ? climate.day({ date: day.date, states: result.states, closures: result.changes?.closures, cleaning: baseline.cleaning[dayIndex] ?? [], outage: disturbance?.outage })
          : null,
      };
    };
    return [
      run('open', baseActions('open', 1)), run('rule', baseActions('rule', 1)),
      ...(ai ? [run('ai', baseActions('ai', state.recording))] : []),
      ...(ownActions ? [run('yours', ownActions)] : []),
    ];
  }, [manifest, baseline, whatIf, climate, day, dayIndex, ai, baseActions, state.recording, ownActions, office, disturbance]);

  const picked = shownRun(state, key);
  const shown = runs.some((r) => r.id === picked) ? picked : 'open';
  const shownDay = runs.find((r) => r.id === shown)?.day;
  const occupancy = useMemo(() => {
    if (!baseline || !shownDay || shownDay === baseline.days[dayIndex]) return baseline;
    return { ...baseline, days: baseline.days.map((d, i) => (i === dayIndex ? shownDay : d)) };
  }, [baseline, shownDay, dayIndex]);

  const yours = useMemo(
    () => (own && ownActions ? { base: own.base, recording: own.recording, changes: ownChanges(baseActions(own.base, own.recording), ownActions) } : null),
    [own, ownActions, baseActions],
  );

  const choose = useCallback((id: RunId) => setState((s) => chooseRun(s, id)), []);
  const pick = useCallback((recording: number) => setState((s) => chooseRecording(s, recording)), []);
  // Without a recording to look at, the visitor sees and changes "All open".
  const fallback = shown !== picked;
  const act = useCallback(
    (action: FloorAction) => setState((s) => actOnRun(fallback ? chooseRun(s, 'open') : s, key, baseActions, action, office)),
    [key, baseActions, office, fallback],
  );
  const reset = useCallback(() => setState((s) => resetRun(s, key)), [key]);

  return {
    occupancy, runs, shown, evening: rule?.evening ?? null, reactions: rule?.reactions ?? NO_REACTION, recordings, recording: state.recording, yours, climate, choose, chooseRecording: pick, act, reset,
  };
}
