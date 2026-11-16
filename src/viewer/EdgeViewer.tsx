import { useEffect, useRef } from 'react';
import type { DeskState, Manifest, View } from '../data/types';
import { EdgeScene } from './EdgeScene';
import type { Daylight } from './sun';

interface Props {
  modelUrl: string;
  manifest: Manifest;
  view: View;
  states: Record<string, DeskState>;
  selected: string | null;
  daylight: Daylight;
  /** How lit each floor is (0…1); shows as glowing windows when it is dark. */
  floorLights: Map<number, number>;
  /** CSS pixels at the bottom of the view covered by UI; the island is framed above it. */
  insetBottom: number;
  onViewRequest: (view: View) => void;
  onSelect: (id: string | null) => void;
  onReady?: () => void;
  onError?: (message: string) => void;
}

/** Thin React wrapper around EdgeScene. The scene is created once; props are pushed into it. */
export function EdgeViewer({ modelUrl, manifest, view, states, selected, daylight, floorLights, insetBottom, onViewRequest, onSelect, onReady, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<EdgeScene | null>(null);
  const latest = useRef({ view, states, selected, daylight, floorLights, insetBottom, onViewRequest, onSelect, onReady, onError });
  latest.current = { view, states, selected, daylight, floorLights, insetBottom, onViewRequest, onSelect, onReady, onError };

  useEffect(() => {
    if (!host.current) return;
    const s = new EdgeScene(host.current, {
      onViewRequest: (v) => latest.current.onViewRequest(v),
      onSelect: (id) => latest.current.onSelect(id),
    });
    scene.current = s;
    let alive = true;
    s.setDaylight(latest.current.daylight);
    s.setInsets(latest.current.insetBottom);
    s.load(modelUrl, manifest)
      .then(() => {
        if (!alive) return;
        s.setStates(latest.current.states);
        s.setView(latest.current.view);
        s.setSelected(latest.current.selected);
        s.setDaylight(latest.current.daylight);
        s.setFloorLights(latest.current.floorLights);
        latest.current.onReady?.();
      })
      .catch((e: unknown) => alive && latest.current.onError?.(e instanceof Error ? e.message : String(e)));
    return () => { alive = false; s.dispose(); scene.current = null; };
  }, [modelUrl, manifest]);

  useEffect(() => { scene.current?.setView(view); }, [view]);
  useEffect(() => { scene.current?.setStates(states); }, [states]);
  useEffect(() => { scene.current?.setSelected(selected); }, [selected]);
  useEffect(() => { scene.current?.setDaylight(daylight); }, [daylight]);
  useEffect(() => { scene.current?.setFloorLights(floorLights); }, [floorLights]);
  useEffect(() => { scene.current?.setInsets(insetBottom); }, [insetBottom]);

  return <div ref={host} className="viewer" />;
}
