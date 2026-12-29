// Checks that every field path in data/*.json is written in data/README.md.
// Each file has a section headed with its name in backticks (for example "## `tools.json`"). A field path must appear
// as a code span (`like.this`) inside its file's section. Keys that name a thing (a tool, a cutter, a graphics level)
// are written once with a placeholder, so the check maps them first. Keys starting with "$" are comments and are skipped.
// Run: node scripts/check-data-docs.mjs   (exit 0 = every path is documented; exit 1 = lists the ones that are not)
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const readme = readFileSync(join(dataDir, 'README.md'), 'utf8');

// Keyed names -> the placeholder the README uses for them.
const KEYED = {
  'tools.json': [
    [/^lathe\.[^.]+\./, 'lathe.<tool>.'],
    [/^mill\.[^.]+\./, 'mill.<cutter>.'],
    [/^hand\.[^.]+\./, 'hand.<tool>.'],
  ],
  'graphics.json': [[/^presets\.[^.]+\./, 'presets.<level>.']],
  'materials.json': [[/^stock\.[^.]+\./, 'stock.<material>.']],
};

// Every leaf path in a value. Arrays of objects add "[]" and are walked; any other array is a leaf.
function leafPaths(value, path, out) {
  if (Array.isArray(value)) {
    if (value.some(v => v && typeof v === 'object' && !Array.isArray(v))) {
      for (const item of value) if (item && typeof item === 'object' && !Array.isArray(item)) leafPaths(item, path + '[]', out);
    } else out.add(path);
    return out;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter(k => !k.startsWith('$'));
    if (keys.length === 0) out.add(path);
    for (const k of keys) leafPaths(value[k], path ? `${path}.${k}` : k, out);
    return out;
  }
  out.add(path);
  return out;
}

// The code spans in one file's section of the README.
function sectionSpans(file) {
  const lines = readme.split('\n');
  const start = lines.findIndex(l => l.startsWith('## ') && l.includes(`\`${file}\``));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (lines[i].startsWith('## ')) { end = i; break; }
  const spans = new Set();
  for (const m of lines.slice(start, end).join('\n').matchAll(/`([^`\n]+)`/g)) spans.add(m[1]);
  return spans;
}

let missing = 0, checked = 0;
const files = readdirSync(dataDir).filter(f => f.endsWith('.json')).sort();
for (const file of files) {
  const data = JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
  const spans = sectionSpans(file);
  if (!spans) { console.error(`README.md has no "## \`${file}\`" section`); missing++; continue; }
  const paths = [...leafPaths(data, '', new Set())].map(p => {
    for (const [re, to] of KEYED[file] ?? []) if (re.test(p)) return p.replace(re, to);
    return p;
  });
  for (const p of new Set(paths)) {
    checked++;
    if (!spans.has(p)) { console.error(`${file}: "${p}" is not documented in data/README.md`); missing++; }
  }
}

// The page's fallback colours (css/style.css :root) must equal data/ui.json theme, both ways. theme wins at start-up,
// so a drift only shows on the first paint; this keeps the two copies in step.
const cssName = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
const rootBlock = /:root\{([^}]*)\}/.exec(readFileSync(join(root, 'css', 'style.css'), 'utf8'))?.[1] ?? '';
const fallback = Object.fromEntries([...rootBlock.matchAll(/--([a-z0-9-]+):\s*([^;]+?)\s*(?:;|$)/g)].map(m => [m[1], m[2].trim().toLowerCase()]));
const theme = Object.entries(JSON.parse(readFileSync(join(dataDir, 'ui.json'), 'utf8')).theme).filter(([k]) => !k.startsWith('$'));
const names = new Set(theme.map(([k]) => cssName(k)));
for (const [k, v] of theme) {
  const n = cssName(k);
  if (!(n in fallback)) { console.error(`css/style.css :root has no --${n} (theme.${k})`); missing++; }
  else if (fallback[n] !== String(v).toLowerCase()) { console.error(`css/style.css :root --${n} is ${fallback[n]}, data/ui.json theme.${k} is ${v}`); missing++; }
  checked++;
}
for (const n of Object.keys(fallback)) if (!names.has(n)) { console.error(`css/style.css :root --${n} has no theme.* entry in data/ui.json`); missing++; }

if (missing) {
  console.error(`\n${missing} problem(s). Add the field to the file's section of data/README.md, and keep css/style.css :root equal to data/ui.json theme.`);
  process.exit(1);
}
console.log(`OK: ${checked} field paths and theme colours are all documented or in step with css/style.css :root.`);
