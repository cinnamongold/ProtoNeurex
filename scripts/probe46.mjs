import { writeFileSync } from 'node:fs';
import { runProbe46 } from './probe46-lib.mjs';

const args = process.argv.slice(2);
let seeds = [20261221, 20261222, 20261223, 20261224, 20261225];
let jsonOut = null;
let mdOut = null;
let verbose = false;
let hard = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--seeds') seeds = args[++i].split(',').map(Number);
  else if (args[i] === '--json') jsonOut = args[++i];
  else if (args[i] === '--out') mdOut = args[++i];
  else if (args[i] === '--verbose') verbose = true;
  else if (args[i] === '--hard') hard = true;
  else throw new Error('unknown argument: ' + args[i]);
}

const result = runProbe46({ seeds, verbose, hard });
console.log(`Probes: ${result.total} total, ${result.passed} passed, ${result.failed} failed`);
console.log('By path:');
for (const [path, row] of Object.entries(result.byPath)) console.log(`  ${path.padEnd(16)} ${row.total - row.failed}/${row.total}`);
console.log('Ranked causes:');
for (const r of result.ranked) console.log(`  ${r.rank}. [${r.kind}] ${r.cause} -- ${r.count} probe(s)`);
if (verbose) for (const f of result.failures) console.log(`  FAIL ${f.id}: ${f.reply} :: ${f.why}`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(result, null, 2));
if (mdOut) {
  const lines = [];
  lines.push('# Weakness hunt 46');
  lines.push('');
  lines.push(`Probe run: **${result.total} probes**, **${result.passed} passed**, **${result.failed} failed** (seeds ${result.seeds.join(', ')}).`);
  lines.push('');
  lines.push('## Ranked failures');
  lines.push('');
  lines.push('| Rank | Kind | Cause | Probes broken | Paths |');
  lines.push('|---:|---|---|---:|---|');
  if (!result.ranked.length) lines.push('| — | — | No probe failure remains | 0 | — |');
  for (const r of result.ranked) lines.push(`| ${r.rank} | ${r.kind} | \`${r.cause}\` | ${r.count} | ${r.paths.join(', ')} |`);
  lines.push('');
  lines.push('## Probe counts by path');
  lines.push('');
  lines.push('| Path | Probes | Failed |');
  lines.push('|---|---:|---:|');
  for (const [path, row] of Object.entries(result.byPath)) lines.push(`| ${path} | ${row.total} | ${row.failed} |`);
  lines.push('');
  lines.push('## Failure details');
  lines.push('');
  if (!result.failures.length) lines.push('No probe failed.');
  else for (const f of result.failures) {
    lines.push(`- **${f.id}** (\`${f.path}\`, ${f.severity})`);
    lines.push(`  - Input: \`${String(f.input).replace(/`/g, '\\`')}\``);
    lines.push(`  - Brain said: \`${String(f.reply).replace(/`/g, '\\`')}\``);
    lines.push(`  - Expected: ${f.expected || 'not recorded'}`);
    lines.push(`  - Why: ${f.why}`);
  }
  lines.push('');
  writeFileSync(mdOut, lines.join('\n') + '\n');
}
