#!/usr/bin/env node

const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const { validate, generate, toMarkdown, loadSchema, loadTemplate, listTemplates } = require('../src/index');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error(`    ${e.message}`);
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(msg || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertIncludes(arr, item, msg) {
  if (!arr.includes(item)) {
    throw new Error(msg || `Expected array to include ${JSON.stringify(item)}`);
  }
}

// ─── loadSchema ───

console.log('\nloadSchema');

test('returns an object with required fields', () => {
  const schema = loadSchema();
  assert(schema.type === 'object');
  assert(Array.isArray(schema.required));
  assertIncludes(schema.required, 'version');
  assertIncludes(schema.required, 'timestamp');
  assertIncludes(schema.required, 'agent');
  assertIncludes(schema.required, 'objective');
  assertIncludes(schema.required, 'status');
});

// ─── validate ───

console.log('\nvalidate');

test('accepts a valid minimal handoff', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'TestBot' },
    objective: 'Run tests',
    status: 'completed',
  });
  assert(result.valid, `Expected valid, got errors: ${result.errors.join(', ')}`);
  assertEqual(result.errors.length, 0);
});

test('accepts a fully populated handoff', () => {
  const result = validate({
    version: '1.0',
    timestamp: '2026-03-15T12:00:00.000Z',
    agent: { name: 'Donatello', role: 'engineer', session_id: 'abc-123' },
    objective: 'Ship AHC',
    status: 'completed',
    decisions: [{ decision: 'Use zero deps', reasoning: 'Simplicity', alternatives_considered: ['axios'] }],
    work_done: ['Built CLI', 'Wrote tests'],
    files_touched: [{ path: 'src/index.js', action: 'modified', summary: 'Added validate' }],
    failed_attempts: [{ attempt: 'Used ajv', reason: 'Too heavy' }],
    open_risks: ['No CI yet'],
    next_actions: [{ action: 'Add CI', priority: 'medium', assignee: 'Tim' }],
    context: { git_branch: 'main', environment_notes: 'Node 18' },
    metadata: { custom_key: 'custom_value' },
  });
  assert(result.valid, `Expected valid, got errors: ${result.errors.join(', ')}`);
});

test('rejects missing required fields', () => {
  const result = validate({});
  assert(!result.valid);
  assert(result.errors.length >= 5, `Expected at least 5 errors, got ${result.errors.length}`);
  assertIncludes(result.errors, 'Missing required field: "version"');
  assertIncludes(result.errors, 'Missing required field: "timestamp"');
  assertIncludes(result.errors, 'Missing required field: "agent"');
  assertIncludes(result.errors, 'Missing required field: "objective"');
  assertIncludes(result.errors, 'Missing required field: "status"');
});

test('rejects invalid version', () => {
  const result = validate({
    version: '2.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('Invalid version')));
});

test('rejects invalid status', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'success',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('Invalid status')));
});

test('rejects invalid timestamp', () => {
  const result = validate({
    version: '1.0',
    timestamp: 'not-a-date',
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('Invalid timestamp')));
});

test('rejects missing agent.name', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { role: 'engineer' },
    objective: 'test',
    status: 'completed',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('agent.name')));
});

test('rejects non-object agent', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: 'Bot',
    objective: 'test',
    status: 'completed',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('must be an object')));
});

test('rejects invalid decisions entry', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
    decisions: [{ reasoning: 'no decision field' }],
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('decisions[0]')));
});

test('rejects invalid files_touched entry', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
    files_touched: [{ path: 'foo.js', action: 'exploded' }],
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('invalid action')));
});

test('rejects invalid next_actions priority', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
    next_actions: [{ action: 'do thing', priority: 'urgent' }],
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('invalid priority')));
});

test('rejects unknown top-level fields', () => {
  const result = validate({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
    foo_bar: 'unexpected',
  });
  assert(!result.valid);
  assert(result.errors.some(e => e.includes('Unknown field')));
});

// ─── generate ───

console.log('\ngenerate');

test('produces a valid handoff with defaults', () => {
  const h = generate({ agent: 'TestBot', objective: 'Build something', git_auto: false });
  assertEqual(h.version, '1.0');
  assertEqual(h.agent.name, 'TestBot');
  assertEqual(h.status, 'partial');
  assert(h.timestamp);
  const v = validate(h);
  assert(v.valid, `Generated handoff invalid: ${v.errors.join(', ')}`);
});

test('respects all options', () => {
  const h = generate({
    agent: 'Bot',
    role: 'researcher',
    objective: 'Research AI',
    status: 'completed',
    session_id: 'sess-1',
    decisions: [{ decision: 'Use papers' }],
    work_done: ['Read 5 papers'],
    files_touched: [{ path: 'notes.md', action: 'created' }],
    failed_attempts: [{ attempt: 'Tried GPT-2', reason: 'Too old' }],
    open_risks: ['Budget'],
    next_actions: [{ action: 'Write summary', priority: 'high' }],
    context: { environment_notes: 'Local' },
    metadata: { topic: 'AI' },
    git_auto: false,
  });
  assertEqual(h.agent.role, 'researcher');
  assertEqual(h.agent.session_id, 'sess-1');
  assertEqual(h.decisions.length, 1);
  assertEqual(h.work_done[0], 'Read 5 papers');
  assertEqual(h.files_touched[0].path, 'notes.md');
  assertEqual(h.metadata.topic, 'AI');
  const v = validate(h);
  assert(v.valid, `Generated handoff invalid: ${v.errors.join(', ')}`);
});

// ─── toMarkdown ───

console.log('\ntoMarkdown');

test('renders minimal handoff as markdown', () => {
  const md = toMarkdown({
    version: '1.0',
    timestamp: '2026-03-15T12:00:00Z',
    agent: { name: 'Bot' },
    objective: 'Test rendering',
    status: 'completed',
  });
  assert(md.includes('# Agent Handoff Capsule'));
  assert(md.includes('**Agent:** Bot'));
  assert(md.includes('**Status:** completed'));
  assert(md.includes('## Objective'));
  assert(md.includes('Test rendering'));
});

test('renders all sections', () => {
  const md = toMarkdown({
    version: '1.0',
    timestamp: '2026-03-15T12:00:00Z',
    agent: { name: 'Bot', role: 'engineer', session_id: 's1' },
    objective: 'Full render',
    status: 'partial',
    decisions: [{ decision: 'Pick A', reasoning: 'Better', alternatives_considered: ['B', 'C'] }],
    work_done: ['Did X'],
    files_touched: [{ path: 'a.js', action: 'modified', summary: 'Changed logic' }],
    failed_attempts: [{ attempt: 'Y', reason: 'Broke' }],
    open_risks: ['Risk 1'],
    next_actions: [{ action: 'Do Z', priority: 'high', assignee: 'Tim' }],
    context: { git_branch: 'feat/x', git_diff_summary: '2 files changed', environment_notes: 'Node 20', dependencies: ['express'] },
  });
  assert(md.includes('(engineer)'));
  assert(md.includes('**Session:** s1'));
  assert(md.includes('## Decisions'));
  assert(md.includes('Pick A'));
  assert(md.includes('Alternatives considered: B, C'));
  assert(md.includes('## Work Done'));
  assert(md.includes('## Files Touched'));
  assert(md.includes('`a.js` (modified)'));
  assert(md.includes('## Failed Attempts'));
  assert(md.includes('## Open Risks'));
  assert(md.includes('## Next Actions'));
  assert(md.includes('[high]'));
  assert(md.includes('→ Tim'));
  assert(md.includes('## Context'));
  assert(md.includes('**Branch:** feat/x'));
  assert(md.includes('**Dependencies:** express'));
});

// ─── templates ───

console.log('\ntemplates');

test('listTemplates returns all 4 templates', () => {
  const t = listTemplates();
  assertEqual(t.length, 4);
  const names = t.map(x => x.name).sort();
  assert(names.includes('engineer'));
  assert(names.includes('researcher'));
  assert(names.includes('writer'));
  assert(names.includes('debug'));
});

test('loadTemplate returns valid template', () => {
  const t = loadTemplate('engineer');
  assert(t._template === true);
  assert(t.agent);
  assert(t.objective !== undefined);
});

test('loadTemplate throws for unknown template', () => {
  let threw = false;
  try { loadTemplate('nonexistent'); } catch { threw = true; }
  assert(threw, 'Expected loadTemplate to throw for unknown template');
});

// ─── CLI integration ───

console.log('\nCLI integration');

const CLI = path.join(__dirname, '..', 'src', 'cli.js');
const TMP = path.join(__dirname, 'tmp');

// Setup tmp dir
if (!fs.existsSync(TMP)) fs.mkdirSync(TMP, { recursive: true });

test('ahc --help prints usage', () => {
  const out = execSync(`node ${CLI} --help`, { encoding: 'utf8' });
  assert(out.includes('agent-handoff-capsule'));
  assert(out.includes('generate'));
  assert(out.includes('validate'));
});

test('ahc schema prints valid JSON schema', () => {
  const out = execSync(`node ${CLI} schema`, { encoding: 'utf8' });
  const schema = JSON.parse(out);
  assertEqual(schema.title, 'Agent Handoff Capsule');
});

test('ahc templates lists templates', () => {
  const out = execSync(`node ${CLI} templates`, { encoding: 'utf8' });
  assert(out.includes('engineer'));
  assert(out.includes('researcher'));
  assert(out.includes('writer'));
  assert(out.includes('debug'));
});

test('ahc generate creates handoff.json', () => {
  const outFile = path.join(TMP, 'gen-test.json');
  execSync(`node ${CLI} generate --agent TestBot --objective "Test gen" --status completed --output ${outFile} --no-git`, { encoding: 'utf8' });
  assert(fs.existsSync(outFile));
  const h = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  assertEqual(h.agent.name, 'TestBot');
  assertEqual(h.status, 'completed');
  const v = validate(h);
  assert(v.valid, `Generated file invalid: ${v.errors.join(', ')}`);
});

test('ahc generate --format markdown creates .md file', () => {
  const outFile = path.join(TMP, 'gen-md.json');
  execSync(`node ${CLI} generate --agent Bot --objective "MD test" --output ${outFile} --format both --no-git`, { encoding: 'utf8' });
  const mdFile = outFile.replace('.json', '.md');
  assert(fs.existsSync(mdFile), 'Markdown file not created');
  const md = fs.readFileSync(mdFile, 'utf8');
  assert(md.includes('# Agent Handoff Capsule'));
});

test('ahc validate accepts valid file', () => {
  const file = path.join(TMP, 'valid.json');
  fs.writeFileSync(file, JSON.stringify({
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: { name: 'Bot' },
    objective: 'test',
    status: 'completed',
  }, null, 2));
  const out = execSync(`node ${CLI} validate ${file}`, { encoding: 'utf8' });
  assert(out.includes('Valid'));
});

test('ahc validate rejects invalid file', () => {
  const file = path.join(TMP, 'invalid.json');
  fs.writeFileSync(file, JSON.stringify({ version: '1.0' }));
  let exitCode = 0;
  try {
    execSync(`node ${CLI} validate ${file}`, { encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    exitCode = e.status;
  }
  assert(exitCode !== 0, 'Expected non-zero exit code for invalid file');
});

test('ahc view renders markdown', () => {
  const file = path.join(TMP, 'view.json');
  fs.writeFileSync(file, JSON.stringify({
    version: '1.0',
    timestamp: '2026-01-01T00:00:00Z',
    agent: { name: 'ViewBot' },
    objective: 'View test',
    status: 'completed',
  }));
  const out = execSync(`node ${CLI} view ${file}`, { encoding: 'utf8' });
  assert(out.includes('ViewBot'));
  assert(out.includes('View test'));
});

test('ahc init creates handoff from template', () => {
  const cwd = path.join(TMP, 'init-test');
  if (!fs.existsSync(cwd)) fs.mkdirSync(cwd, { recursive: true });
  execSync(`node ${CLI} init engineer`, { encoding: 'utf8', cwd });
  const file = path.join(cwd, 'handoff.json');
  assert(fs.existsSync(file));
  const h = JSON.parse(fs.readFileSync(file, 'utf8'));
  assertEqual(h.version, '1.0');
  assert(h.agent);
});

// Cleanup
fs.rmSync(TMP, { recursive: true, force: true });

// ─── Summary ───

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
