/**
 * Writes src/scene/day.json from the simulation (see sceneDay.ts), and model/Daten/scene_floor_07.json: what stands where on level 7, for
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

const floor = placementsOf(manifest, 7, day.wings);
writeFileSync('model/Daten/scene_floor_07.json', `{\n${Object.entries(floor).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(`Wrote model/Daten/scene_floor_07.json: ${floor.desks.length} desks, ${floor.lamps.length} lamps, ${floor.windows.length} windows, ${floor.tables.length} meeting tables, ${floor.plants.length} plants.`);
