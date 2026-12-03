// stage.js — screenshot staging for the maker's own captures.
//
// With ?shot=<scene>&seed=<n> in the URL the game does not wait for a
// human: it builds the named scene deterministically (the race scenes
// fast-forward the real simulation with the autopilot driving, fixed
// steps, seeded) and raises window.__shotReady once the frame is on
// screen, so a headless browser can photograph the game's own code
// exactly as a player would see it. Without ?shot= this module does
// nothing.

import { createRace, updateRace, autopilotInput, TOTAL_LAPS } from './race.js';
import { TRACK } from './circuit.js';

const FIXED_DT = 1 / 60;

function runUntil(race, predicate, maxSteps) {
  race.phase = 'running';
  race.countdown = 0;
  let steps = 0;
  while (!predicate(race) && steps < maxSteps) {
    updateRace(race, FIXED_DT, autopilotInput(race, race.player));
    steps += 1;
  }
  return steps;
}

export function stageFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (!shot) return null;
  const seed = Number(params.get('seed') ?? '11') || 11;

  if (shot === 'title') {
    return { screen: 'title', selected: 1, seed };
  }
  if (shot === 'grid') {
    const race = createRace('garuda', seed);
    race.lightsShown = 2; // two red lights lit, field on the grid
    return { screen: 'race', race, seed };
  }
  if (shot === 'race') {
    const race = createRace('garuda', seed);
    // Drive to the northern S-curves on lap 2 and stop with the field
    // close around the player.
    runUntil(race, (r) => r.player.progress > TRACK.length * 1.52, 60 * 240);
    return { screen: 'race', race, seed };
  }
  if (shot === 'finish') {
    const race = createRace('garuda', seed);
    runUntil(race, (r) => r.racers.every((x) => x.finished), 60 * 600);
    return { screen: 'results', race, seed };
  }
  return null;
}

export { TOTAL_LAPS };
