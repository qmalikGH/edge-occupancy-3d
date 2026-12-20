/**
 * Writes src/scene/day.json from the simulation (see sceneDay.ts). Free, a few seconds; needed again only if the simulation
 * or the scene's date changes. Usage: npm run scene
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseManifest } from '../src/data/manifest.ts';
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
