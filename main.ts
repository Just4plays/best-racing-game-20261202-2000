// Sirkuit Senja — hand-in program (Node 22, standard library only).
//
// The game itself is the static site in game/ (open game/index.html in a
// desktop browser, no build step, no network). This program delivers it:
// it copies game/ and screenshots/ from beside this file into the output
// directory and writes dossier.json there with the vendored make.fun
// library, exactly the bytes the gate rebuilds and compares.
//
// Run it locally the way the grader does, twice, and compare:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// MAKEFUN_OUTPUT_DIR stands in for /output outside the grader.

import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps the sealed gate scores with: the dossier text budget, the
// screenshot count and size, and the game tree limits. Anything over one
// of these is an entry the gate would refuse, so buildDossier is told
// about all of them up front.
const caps: DossierCaps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
};

function deliver(): void {
  mkdirSync(outDir, { recursive: true });
  cpSync(join(repoDir, 'game'), join(outDir, 'game'), { recursive: true });
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  const shots = join(repoDir, 'screenshots');
  if (existsSync(shots)) cpSync(shots, join(outDir, 'screenshots'), { recursive: true });
  const dossier = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
}

try {
  deliver();
} catch (err) {
  if (err instanceof DossierError) {
    // One clear line about what the gate would refuse, then a non-zero
    // exit so a local run shows the problem before the entry is sent.
    console.error(`sirkuit-senja: dossier refused: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}

// A tiny sanity echo for local runs: how big the delivered tree is.
if (process.env.MAKEFUN_OUTPUT_DIR !== undefined && process.exitCode !== 1) {
  const bytes = statSync(join(outDir, 'dossier.json')).size;
  console.log(`sirkuit-senja: handed in game/ + screenshots/ + dossier.json (${bytes} bytes)`);
}
