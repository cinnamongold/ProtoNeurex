// Weakness hunt probe harness. Run with:
//   node scripts/probe.mjs [--seed 20261221] [--json /tmp/probe.json] [--out docs/WEAKNESS.md]
import { writeFileSync } from 'node:fs';
import { runProbes, renderWeaknessReport } from './probe-lib.mjs';

const args = process.argv.slice(2);
let seed = 20261221;
let jsonOut = null;
let mdOut = null;
let verbose = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--seed') seed = Number(args[++i]);
  else if (args[i] === '--json') jsonOut = args[++i];
  else if (args[i] === '--out') mdOut = args[++i];
  else if (args[i] === '--verbose') verbose = true;
  else throw new Error('unknown argument: ' + args[i]);
}
const result = runProbes({ seed, verbose });
console.log(`Probes: ${result.total} total, ${result.passed} passed, ${result.failed} failed`);
console.log('By path:');
for (const [path, row] of Object.entries(result.byPath)) console.log(`  ${path.padEnd(16)} ${row.total - row.failed}/${row.total}`);
console.log('Ranked causes:');
for (const r of result.ranked) console.log(`  ${r.rank}. [${r.kind}] ${r.cause} -- ${r.count} probe(s): ${r.probes.join(', ')}`);
if (verbose) {
  for (const f of result.failures) console.log(`  FAIL ${f.id}: ${f.reply} :: ${f.why}`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(result, null, 2));
if (mdOut) writeFileSync(mdOut, renderWeaknessReport(result, { seed }));
