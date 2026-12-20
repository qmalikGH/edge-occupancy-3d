/**
 * Who the people on the floor in full quality are and how they move: typing while it is fine; above 26° some fan themselves with a sheet of
 * paper, the others sit back. The same desk is always the same person, left and right. Pure: times in seconds, angles in radians.
 */

export type Cut = 'Short' | 'Long' | 'Bun';
export interface Look { shirt: string; skin: string; hair: string; cut: Cut; /** Slightly different heights. */ size: number; /** Their own time, so that nobody moves in step. */ phase: number; fans: boolean }

/** Calm colours; nothing near the red and orange of the heat. */
const SHIRTS = ['#34506f', '#8fa3b5', '#e4e0d6', '#4c6a5c', '#6b6f8f', '#b9c4b4', '#2c3440', '#a7b8c9'];
const SKINS = ['#e6b89a', '#d09a76', '#a86f4c', '#6f452f', '#f0cbb0', '#8a5a3c'];
const HAIRS = ['#1d1714', '#3b2619', '#6a4426', '#a07a45', '#8c8c8c', '#24201f'];
const CUTS: Cut[] = ['Short', 'Long', 'Bun', 'Short', 'Long'];

/** A fixed number 0 … 1 for a text: the same desk always gives the same person. */
export function hash(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const pick = <T>(list: readonly T[], at: number): T => list[Math.min(list.length - 1, Math.floor(at * list.length))] as T;

export const lookOfPerson = (desk: string): Look => ({
  shirt: pick(SHIRTS, hash(desk, 1)), skin: pick(SKINS, hash(desk, 2)), hair: pick(HAIRS, hash(desk, 3)), cut: pick(CUTS, hash(desk, 4)),
  size: 0.95 + 0.1 * hash(desk, 5), phase: hash(desk, 6) * 60, fans: hash(desk, 7) < 0.65,
});

export interface Pose {
  /** Head: up and down (up is positive), to the side. */
  nod: number;
  turn: number;
  /** The whole upper body leans back by this. */
  lean: number;
  /** Arms about the shoulder: raised, and to the inside. */
  right: { raise: number; inside: number };
  left: { raise: number; inside: number };
  /** The sheet of paper is in the hand. */
  fan: boolean;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** `heat`: 0 works as usual … 1 it is too hot. `still`: no movement, but the pose that belongs to the heat. */
export function poseOf(look: Pick<Look, 'phase' | 'fans'>, time: number, heat: number, still = false): Pose {
  const t = still ? look.phase : time + look.phase;
  // Looks at the screen, and now and then for a moment to the side.
  const glance = Math.max(0, Math.sin(t * 0.37) - 0.86) * 5 * Math.sign(Math.sin(t * 0.11));
  const typing = Math.sin(t * 0.8) > -0.4 ? 1 : 0.15;
  const key = (shift: number) => 0.035 * typing * Math.sin(t * 11 + shift) * Math.sin(t * 2.3 + shift);
  const wave = 0.30 * Math.sin(t * 8.5);
  return {
    nod: mix(-0.12 + 0.03 * Math.sin(t * 0.6), look.fans ? 0.08 : 0.30, heat),
    turn: mix(glance * 0.5, 0.12 * Math.sin(t * 0.5), heat),
    lean: mix(0.015 * Math.sin(t * 0.4), look.fans ? 0.10 : 0.24, heat),
    right: look.fans ? { raise: mix(key(0), 1.12 + wave * 0.35, heat), inside: mix(0, 0.42 + wave, heat) } : { raise: mix(key(0), -0.42, heat), inside: mix(0, -0.12, heat) },
    left: { raise: mix(key(2), -0.40, heat), inside: mix(0, -0.10, heat) },
    fan: look.fans && heat > 0.35,
  };
}
