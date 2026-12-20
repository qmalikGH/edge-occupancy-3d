/**
 * Writes src/scene/day.json from the simulation (see sceneDay.ts), and model/Daten/scene_floors.json: what stands where on the office floors, for
 * the Blender script model/Skripte/build_kit.py (see src/scene/placements.ts). Free, a few seconds; needed again only if the simulation
 * or the scene's date changes. Usage: npm run scene
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseManifest } from '../src/data/manifest.ts';
import { placementsOf } from '../src/scene/placements.ts';
import type { DayPattern } from './daypattern.ts';
import { createReplay } from './replay.ts';
import { sceneDay } from './sceneDay.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const manifest = parseManifest(read('public/manifest.json'));
const day = sceneDay(manifest, createReplay(manifest, (read('tools/calibration.json') as { dayPattern: DayPattern }).dayPattern));
// One line per wing and per half hour, so a change is readable in a diff.
const lines = (list: unknown[]) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
writeFileSync('src/scene/day.json', `{"synthetic":true,"date":"${day.date}","wings":${lines(day.wings)},\n"people":${lines(day.people)},\n"desks":${JSON.stringify(day.desks)}}\n`);
console.log(`Wrote src/scene/day.json: ${day.desks.length} people in ${day.wings.length} wings on ${day.date}.`);

const floors = manifest.floors.map((f) => f.level).filter((level) => day.wings.some((w) => w.floor === level)).map((level) => placementsOf(manifest, level, day.wings));
// One line per kind of thing and floor.
writeFileSync('model/Daten/scene_floors.json', `[\n${floors.map((f) => `{\n${Object.entries(f).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}`).join(',\n')}\n]\n`);
console.log(`Wrote model/Daten/scene_floors.json: ${floors.length} floors, ${floors.reduce((s, f) => s + f.desks.length, 0)} desks, ${floors.reduce((s, f) => s + f.lamps.length, 0)} lamps.`);
