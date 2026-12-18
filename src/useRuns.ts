/**
 * The runs of the selected day (src/data/runs.ts) and the one the app shows: all floors open, the fixed rule, and
 * "Yours" once the visitor closed or reopened a floor. Own changes are kept per date, in memory, until Reset or a
 * reload. Only the selected day is recalculated; every other day stays as loaded.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FloorAction } from './data/actions';
import type { DayDeriver } from './data/derive';
import type { FloorPlan } from './data/floorsNeeded';
import {
  actOnRun, type BaseRun, chooseRun, type OwnChange, ownChanges, resetRun, ruleActions, type RunFigures, runFigures, type RunId, settleRun, shownRun, START,
  yoursActions,
} from './data/runs';
import type { Manifest, Occupancy, OccupancyDay } from './data/types';
import { createWhatIf } from './data/whatIf';

export interface Run {
  id: RunId;
  actions: FloorAction[];
  /** The day as it goes in this run. */
  day: OccupancyDay;
  /** Null on a day the building is closed. */
  figures: RunFigures | null;
}

export interface Runs {
  /** The loaded data with the selected day as the shown run has it. */
  occupancy: Occupancy | null;
  /** The runs of the selected day: all open, fixed rule, and "Yours" if there is one. */
  runs: Run[];
  shown: RunId;
  /** What the visitor changed on the selected day, and on which run. */
  yours: { base: BaseRun; changes: OwnChange[] } | null;
  choose: (id: RunId) => void;
  /** Close or reopen a floor, on the run shown. */
  act: (action: FloorAction) => void;
  /** Drop the visitor's changes of the selected day and show the run they were built on. */
  reset: () => void;
}

export function useRuns(
  manifest: Manifest | null, loaded: { occupancy: Occupancy; deriveDay: DayDeriver } | null, dayIndex: number, plan: FloorPlan | null, office: readonly number[],
): Runs {
  const [state, setState] = useState(START);
  const baseline = loaded?.occupancy ?? null;
  const day = baseline?.days[dayIndex];
  const date = day?.date ?? '';
  const shown = shownRun(state, date);
  const own = state.ownByDate.get(date);
  useEffect(() => setState((s) => settleRun(s, date)), [state, date]);

  const whatIf = useMemo(() => (manifest && loaded ? createWhatIf(manifest, loaded.deriveDay) : null), [manifest, loaded]);
  const rule = useMemo(() => (plan ? ruleActions(plan, office) : []), [plan, office]);
  const ownActions = useMemo(() => (own ? yoursActions(own, rule, office) : null), [own, rule, office]);
  const runs = useMemo((): Run[] => {
    if (!manifest || !baseline || !whatIf || !day) return [];
    const run = (id: RunId, actions: FloorAction[]): Run => {
      const result = whatIf(day, actions);
      return { id, actions, day: result, figures: runFigures(result, baseline, manifest, office) };
    };
    return [run('open', []), run('rule', rule), ...(ownActions ? [run('yours', ownActions)] : [])];
  }, [manifest, baseline, whatIf, day, rule, ownActions, office]);

  const shownDay = runs.find((r) => r.id === shown)?.day;
  const occupancy = useMemo(() => {
    if (!baseline || !shownDay || shownDay === baseline.days[dayIndex]) return baseline;
    return { ...baseline, days: baseline.days.map((d, i) => (i === dayIndex ? shownDay : d)) };
  }, [baseline, shownDay, dayIndex]);

  const yours = useMemo(
    () => (own && ownActions ? { base: own.base, changes: ownChanges(own.base === 'rule' ? rule : [], ownActions) } : null),
    [own, ownActions, rule],
  );

  const choose = useCallback((id: RunId) => setState((s) => chooseRun(s, id)), []);
  const act = useCallback((action: FloorAction) => setState((s) => actOnRun(s, date, rule, action, office)), [date, rule, office]);
  const reset = useCallback(() => setState((s) => resetRun(s, date)), [date]);

  return { occupancy, runs, shown, yours, choose, act, reset };
}
