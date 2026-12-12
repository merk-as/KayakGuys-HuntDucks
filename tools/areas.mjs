// Lists which parts of the game a change touches, so a reviewer can see at a glance whether a
// pull request stays in one area.  Usage: node tools/areas.mjs [base-branch]   (default: origin/main)
import { execFileSync } from 'node:child_process';

const AREAS = [
  ['Hunts', /^js\/hunts\//, 'low risk: data only, checked by tools/check.mjs'],
  ['Scene (3D marsh)', /^js\/world\//, 'visual only: look at it in a browser'],
  ['Species data', /^js\/data\/|^images\/thumbs\//, 'changes what birds look like and their field marks'],
  ['Menus and styles', /^index\.html$|^style\.css$|^images\/|^icons\/|^fonts\//, 'check the menus on a phone'],
  ['Core game', /^js\/core\//, 'HIGH: rules, scoring, shooting and the duck renderer. Review line by line'],
  ['Libraries', /^js\/vendor\//, 'HIGH: third-party code. Only update from the official release'],
  ['Checks and setup', /^tools\/|^\.github\/|^_headers$|^robots\.txt$/, 'HIGH: changes what gets checked or deployed'],
  ['Docs', /\.md$|^LICENSE$/, 'low risk'],
];
const base = process.argv[2] || 'origin/main';
let files = [];
try { files = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean); }
catch (e) { console.log(`Could not compare with ${base}: ${e.message}`); process.exit(0); }
const hit = new Map();
for (const f of files) {
  const a = AREAS.find(([, re]) => re.test(f)) || ['Other', null, 'not in a known area: look closely'];
  if (!hit.has(a[0])) hit.set(a[0], { note: a[2], files: [] });
  hit.get(a[0]).files.push(f);
}
console.log('## Areas changed\n');
if (!hit.size) console.log('No files changed.');
for (const [name, { note, files: fs }] of hit) console.log(`- **${name}** (${fs.length} file${fs.length === 1 ? '' : 's'}): ${note}\n${fs.map((f) => `  - \`${f}\``).join('\n')}`);
console.log(hit.size > 1 ? `\n⚠️ This pull request touches ${hit.size} areas. Ask for it to be split if that wasn't the plan.` : '\n✅ One area only.');
