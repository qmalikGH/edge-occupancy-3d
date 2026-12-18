/**
 * The runs of the selected day (src/data/runs.ts) and the one the app shows: all floors open, the fixed rule, a recorded
 * run of the AI operator, and "Yours" once the visitor closed or reopened a floor. Own changes are kept per date, in
 * memory, until Reset or a reload. Only the selected day is recalculated; every other day stays as loaded.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FloorAction } from './data/actions';
import type { DayDeriver } from './data/derive';
import type { FloorPlan } from './data/floorsNeeded';
import { type Recording, recordingActions, type Recordings } from './data/recordings';
import {
  actOnRun, type BaseActions, type BaseRun, chooseRecording, chooseRun, type OwnChange, ownChanges, resetRun, type RunFigures, runFigures, type RunId,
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
  shown: RunId;
  /** What the fixed rule worked out for 18:00. Null on a day the building is closed. */
  evening: FloorPlan | null;
  /** The AI recordings of the selected day (empty without recordings) and the one in the "AI" column (1, 2, …). */
  recordings: readonly Recording[];
  recording: number;
  yours: Yours | null;
  choose: (id: RunId) => void;
  /** Pick an AI recording and show it. */
  chooseRecording: (recording: number) => void;
  /** Close or reopen a floor, on the run shown. */
  act: (action: FloorAction) => void;
  /** Drop the visitor's changes of the selected day and show the run they were built on. */
  reset: () => void;
}

const NONE: readonly Recording[] = [];

export function useRuns(
  manifest: Manifest | null, loaded: { occupancy: Occupancy; deriveDay: DayDeriver } | null, ai: Recordings | null, dayIndex: number,
  plan: FloorPlan | null, office: readonly number[],
): Runs {
  const [state, setState] = useState(START);
  const baseline = loaded?.occupancy ?? null;
  const day = baseline?.days[dayIndex];
  const date = day?.date ?? '';
  const shown = shownRun(state, date);
  const own = state.ownByDate.get(date);
  useEffect(() => setState((s) => settleRun(s, date)), [state, date]);

  const whatIf = useMemo(() => (manifest && loaded ? createWhatIf(manifest, loaded.deriveDay) : null), [manifest, loaded]);
  const rule = useMemo(
    () => (plan && whatIf && date ? ruleRun(plan, office, (actions, minute) => whatIf.snapshot(date, actions, minute)) : null),
    [plan, office, whatIf, date],
  );
  const recordings = ai?.days[date] ?? NONE;
  const baseActions = useMemo((): BaseActions => {
    const recorded = recordings.map(recordingActions);
    return (base, recording) => (base === 'rule' ? rule?.actions : base === 'ai' ? recorded[recording - 1] : undefined) ?? [];
  }, [rule, recordings]);
  const ownActions = useMemo(() => (own ? yoursActions(own, baseActions, office) : null), [own, baseActions, office]);
  const runs = useMemo((): Run[] => {
    if (!manifest || !baseline || !whatIf || !day) return [];
    const run = (id: RunId, actions: readonly FloorAction[]): Run => {
      const result = whatIf.recalculate(day, actions);
      return { id, actions, day: result, figures: runFigures(result, baseline, manifest, office) };
    };
    return [
      run('open', []), run('rule', baseActions('rule', 1)),
      ...(ai ? [run('ai', baseActions('ai', state.recording))] : []),
      ...(ownActions ? [run('yours', ownActions)] : []),
    ];
  }, [manifest, baseline, whatIf, day, ai, baseActions, state.recording, ownActions, office]);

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
  const act = useCallback((action: FloorAction) => setState((s) => actOnRun(s, date, baseActions, action, office)), [date, baseActions, office]);
  const reset = useCallback(() => setState((s) => resetRun(s, date)), [date]);

  return {
    occupancy, runs, shown, evening: rule?.evening ?? null, recordings, recording: state.recording, yours, choose, chooseRecording: pick, act, reset,
  };
}
