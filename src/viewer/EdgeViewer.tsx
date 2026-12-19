import { useEffect, useRef, useState } from 'react';
import type { DeskState, Manifest, View } from '../data/types';
import { EdgeScene } from './EdgeScene';
import type { WingTemperature } from './heatView';
import type { FloorLabel } from './labels';
import type { Daylight } from './sun';

/** Why the 3D view is not there: no WebGL in this browser, or the context was lost while running. */
export type ViewerProblem = 'unsupported' | 'lost';

interface Props {
  modelUrl: string;
  /** Picture of the model shown in place of the 3D view when it cannot run. */
  stillUrl: string;
  manifest: Manifest;
  view: View;
  states: Record<string, DeskState>;
  /** Temperature view: how warm every wing is at the shown time; null for the normal look. */
  temperatures: readonly WingTemperature[] | null;
  selected: string | null;
  daylight: Daylight;
  /** How lit each floor is (0…1); shows as glowing windows when it is dark. */
  floorLights: Map<number, number>;
  /** Floors closed by an action at the shown time; their windows stay dark. */
  closedFloors: Set<number>;
  /** Labels beside the floors in the exploded view. */
  floorLabels: FloorLabel[];
  /** CSS pixels at the bottom of the view covered by UI; the island is framed above it. */
  insetBottom: number;
  onViewRequest: (view: View) => void;
  onSelect: (id: string | null) => void;
  onReady?: () => void;
  onError?: (message: string) => void;
  onUnavailable?: (problem: ViewerProblem) => void;
}

const MESSAGE: Record<ViewerProblem, { title: string; text: string }> = {
  unsupported: {
    title: 'The 3D view cannot start in this browser.',
    text: 'It needs WebGL 2, which is switched off or not available here. Turning on hardware acceleration in the browser settings, or another browser or device, usually helps.',
  },
  lost: {
    title: 'The 3D view stopped.',
    text: 'The browser took the 3D graphics away, for example after the computer slept or with many 3D pages open.',
  },
};

/**
 * Thin React wrapper around EdgeScene. The scene is created once; props are pushed into it.
 * Without WebGL (or after the context is lost) it shows a still picture and a short message instead.
 */
export function EdgeViewer({ modelUrl, stillUrl, manifest, view, states, temperatures, selected, daylight, floorLights, closedFloors, floorLabels, insetBottom, onViewRequest, onSelect, onReady, onError, onUnavailable }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<EdgeScene | null>(null);
  const [problem, setProblem] = useState<ViewerProblem | null>(null);
  const latest = useRef({ view, states, temperatures, selected, daylight, floorLights, closedFloors, floorLabels, insetBottom, onViewRequest, onSelect, onReady, onError, onUnavailable });
  latest.current = { view, states, temperatures, selected, daylight, floorLights, closedFloors, floorLabels, insetBottom, onViewRequest, onSelect, onReady, onError, onUnavailable };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const report = (p: ViewerProblem) => {
      setProblem(p);
      latest.current.onUnavailable?.(p);
    };
    let s: EdgeScene;
    try {
      s = new EdgeScene(el, {
        onViewRequest: (v) => latest.current.onViewRequest(v),
        onSelect: (id) => latest.current.onSelect(id),
        onContextLost: () => report('lost'),
      });
    } catch (e) {
      // three.js throws when it cannot get a WebGL 2 context. Keep the rest of the app running.
      console.warn('3D view unavailable:', e instanceof Error ? e.message : e);
      el.replaceChildren();
      report('unsupported');
      return;
    }
    scene.current = s;
    let alive = true;
    s.setDaylight(latest.current.daylight);
    s.setInsets(latest.current.insetBottom);
    s.load(modelUrl, manifest)
      .then(() => {
        if (!alive) return;
        s.setStates(latest.current.states);
        s.setTemperatures(latest.current.temperatures);
        s.setView(latest.current.view);
        s.setSelected(latest.current.selected);
        s.setDaylight(latest.current.daylight);
        s.setFloorLights(latest.current.floorLights);
        s.setClosedFloors(latest.current.closedFloors);
        s.setFloorLabels(latest.current.floorLabels);
        latest.current.onReady?.();
      })
      .catch((e: unknown) => alive && latest.current.onError?.(e instanceof Error ? e.message : String(e)));
    return () => { alive = false; s.dispose(); scene.current = null; };
  }, [modelUrl, manifest]);

  useEffect(() => { scene.current?.setView(view); }, [view]);
  useEffect(() => { scene.current?.setStates(states); }, [states]);
  useEffect(() => { scene.current?.setTemperatures(temperatures); }, [temperatures]);
  useEffect(() => { scene.current?.setSelected(selected); }, [selected]);
  useEffect(() => { scene.current?.setDaylight(daylight); }, [daylight]);
  useEffect(() => { scene.current?.setFloorLights(floorLights); }, [floorLights]);
  useEffect(() => { scene.current?.setClosedFloors(closedFloors); }, [closedFloors]);
  useEffect(() => { scene.current?.setFloorLabels(floorLabels); }, [floorLabels]);
  useEffect(() => { scene.current?.setInsets(insetBottom); }, [insetBottom]);

  const message = problem ? MESSAGE[problem] : null;
  return (
    <div className="viewer">
      <div ref={host} className="viewer-canvas" />
      {message && (
        <div className="viewer-fallback" style={{ paddingBottom: Math.max(24, insetBottom + 16) }}>
          <img src={stillUrl} alt="The 3D model at night: the building on its island with lit windows and street lamps" />
          <div className="viewer-message" role="status">
            <b>{message.title}</b>
            <span>{message.text} The figures in the panel still follow the selected day and time.</span>
            <button onClick={() => window.location.reload()}>Reload the page</button>
          </div>
        </div>
      )}
    </div>
  );
}
