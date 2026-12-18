/**
 * The runs of the selected day (src/data/runs.ts) and the one the app shows: all floors open, the fixed rule, and
 * "Yours" once the visitor closed or reopened a floor. Own changes are kept per date, in memory, until Reset or a
 * reload. Only the selected day is recalculated; every other day stays as loaded.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FloorAction } from './data/actions';
import type { DayDeriver } from './data/derive';
import type { FloorPlan } from './data/floorsNeeded';
import { actOn, type BaseRun, type OwnChange, ownChanges, ruleActions, type RunFigures, runFigures, type RunId, sameActions } from './data/runs';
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

/** "Yours" of one day: the run it was built on and the full list of actions (the run's and the visitor's). */
interface Own {
  base: BaseRun;
  actions: FloorAction[];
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
  // The choice stays when the day changes: the run the visitor picked, and whether they want their own changes on
  // days that have some.
  const [chosen, setChosen] = useState<{ base: BaseRun; own: boolean }>({ base: 'open', own: false });
  const [ownByDate, setOwnByDate] = useState<ReadonlyMap<string, Own>>(() => new Map());

  const baseline = loaded?.occupancy ?? null;
  const day = baseline?.days[dayIndex];
  const own = day ? ownByDate.get(day.date) : undefined;
  const shown: RunId = chosen.own && own ? 'yours' : chosen.base;
  // Days without own changes show the run the last shown "Yours" was built on.
  useEffect(() => {
    if (shown === 'yours' && own && own.base !== chosen.base) setChosen({ base: own.base, own: true });
  }, [shown, own, chosen.base]);

  const whatIf = useMemo(() => (manifest && loaded ? createWhatIf(manifest, loaded.deriveDay) : null), [manifest, loaded]);
  const rule = useMemo(() => (plan ? ruleActions(plan, office) : []), [plan, office]);
  const runs = useMemo((): Run[] => {
    if (!manifest || !baseline || !whatIf || !day) return [];
    const run = (id: RunId, actions: FloorAction[]): Run => {
      const result = whatIf(day, actions);
      return { id, actions, day: result, figures: runFigures(result, baseline, manifest, office) };
    };
    return [run('open', []), run('rule', rule), ...(own ? [run('yours', own.actions)] : [])];
  }, [manifest, baseline, whatIf, day, rule, own, office]);

  const shownDay = runs.find((r) => r.id === shown)?.day;
  const occupancy = useMemo(() => {
    if (!baseline || !shownDay || shownDay === baseline.days[dayIndex]) return baseline;
    return { ...baseline, days: baseline.days.map((d, i) => (i === dayIndex ? shownDay : d)) };
  }, [baseline, shownDay, dayIndex]);

  const yours = useMemo(() => (own ? { base: own.base, changes: ownChanges(own.base === 'rule' ? rule : [], own.actions) } : null), [own, rule]);

  const date = day?.date;
  const choose = useCallback((id: RunId) => {
    setChosen((c) => (id === 'yours' ? { ...c, own: true } : { base: id, own: false }));
  }, []);
  const keep = useCallback((next: Own | null) => {
    if (!date) return;
    setOwnByDate((prev) => {
      const map = new Map(prev);
      if (next) map.set(date, next);
      else map.delete(date);
      return map;
    });
  }, [date]);
  const act = useCallback((action: FloorAction) => {
    const base: BaseRun = shown === 'yours' ? (own?.base ?? 'open') : shown;
    const baseActions = base === 'rule' ? rule : [];
    const actions = actOn(shown === 'yours' ? (own?.actions ?? []) : baseActions, action, (f) => office.includes(f));
    const changed = !sameActions(actions, baseActions);
    keep(changed ? { base, actions } : null);
    setChosen({ base, own: changed });
  }, [shown, own, rule, office, keep]);
  const reset = useCallback(() => {
    if (!own) return;
    keep(null);
    setChosen({ base: own.base, own: false });
  }, [own, keep]);

  return { occupancy, runs, shown, yours, choose, act, reset };
}
