// Checks a skill directory against the Agent Skills rules (https://agentskills.io/specification)
// and the Claude skill authoring limits. Usage: node scripts/check-skill.mjs skills/zapclaw-whatsapp
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? '');
const errors = [];
const fail = (message) => errors.push(message);

const file = join(dir, 'SKILL.md');
if (!existsSync(file)) {
  console.error(`No SKILL.md in ${dir}`);
  process.exit(1);
}
const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
if (!match) {
  console.error('SKILL.md must start with YAML front matter between --- lines');
  process.exit(1);
}
const [, front, body] = match;

// A small reader for the flat front matter this skill uses: key: value, plus one level of nested keys.
const fields = {};
let parent = null;
for (const line of front.split('\n')) {
  const nested = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(.*)$/);
  const top = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
  if (nested && parent) fields[parent][nested[1]] = nested[2].replace(/^"|"$/g, '');
  else if (top) {
    parent = top[1];
    fields[parent] = top[2] === '' ? {} : top[2];
  }
}

const name = fields.name;
if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
  fail('name: 1-64 characters, lowercase letters, digits and single hyphens, not starting or ending with a hyphen');
}
if (name !== basename(dir)) fail(`name "${name}" must match the directory name "${basename(dir)}"`);
if (/anthropic|claude/.test(String(name))) fail('name must not contain the reserved words anthropic or claude');
const description = fields.description;
if (typeof description !== 'string' || description.length < 1 || description.length > 1024) fail('description: 1-1024 characters');
if (/<[a-z/][^>]*>/i.test(String(description))) fail('description must not contain XML tags');
if (typeof fields.compatibility === 'string' && fields.compatibility.length > 500) fail('compatibility: at most 500 characters');
const known = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
for (const key of Object.keys(fields)) if (!known.has(key)) fail(`unknown front matter field: ${key}`);
if (fields.metadata && typeof fields.metadata !== 'object') fail('metadata must be a map');

// The skill carries the version of the repository, the first heading of CHANGELOG.md:
// an agent that installed the skill alone can then tell which release it holds.
const changelog = join(dir, '..', '..', 'CHANGELOG.md');
if (existsSync(changelog)) {
  const released = readFileSync(changelog, 'utf8').match(/^## (\d+\.\d+\.\d+)\b/m)?.[1];
  const version = fields.metadata?.version;
  if (released && version !== released) fail(`metadata.version is "${version}" and CHANGELOG.md is at ${released}: keep them equal`);
}

const lines = body.split('\n').length;
if (lines >= 500) fail(`the SKILL.md body has ${lines} lines; keep it under 500`);

// Every relative link must exist, and linked files must not link onward (one level deep).
for (const [, target] of body.matchAll(/\]\(([^)#]+?)(?:#[^)]*)?\)/g)) {
  if (/^[a-z]+:/i.test(target)) continue;
  const linked = join(dir, target);
  if (!existsSync(linked)) {
    fail(`broken link: ${target}`);
    continue;
  }
  const inner = readFileSync(linked, 'utf8');
  for (const [, deeper] of inner.matchAll(/\]\(([^)#]+?\.md)(?:#[^)]*)?\)/g)) {
    if (!/^[a-z]+:/i.test(deeper) && resolve(dirname(linked), deeper) !== file) fail(`${target} links to ${deeper}: keep references one level deep`);
  }
  if (inner.split('\n').length > 100 && !/^## Contents$/m.test(inner)) fail(`${target} is over 100 lines and needs a "## Contents" section`);
}

if (errors.length > 0) {
  console.error(errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}
console.log(`ok: ${name} (${lines} body lines)`);
