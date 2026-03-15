#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { validate, generate, toMarkdown, loadTemplate, listTemplates } = require('./index');

const args = process.argv.slice(2);
const command = args[0];

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return flags;
}

function usage() {
  console.log(`
agent-handoff-capsule (ahc) — structured handoff files for AI agent sessions

Usage:
  ahc generate [options]     Generate a handoff capsule from the current session
  ahc validate <file>        Validate a handoff JSON file against the schema
  ahc view <file>            Render a handoff file as readable markdown
  ahc templates              List available templates
  ahc init <template>        Create a handoff file from a template
  ahc schema                 Print the JSON schema

Commands:
  generate    Create a new handoff capsule (auto-detects git context)
  validate    Check a handoff.json file for schema compliance
  view        Pretty-print a handoff file as markdown
  templates   Show available starter templates
  init        Start a new handoff from a template
  schema      Output the raw JSON schema

Generate options:
  --agent <name>         Agent/person name (default: $USER or "unknown")
  --role <role>          Agent role (engineer, researcher, writer, etc.)
  --objective <text>     What this session was trying to accomplish
  --status <status>      completed | partial | blocked | failed (default: partial)
  --session-id <id>      Optional session/run identifier
  --output <file>        Output file path (default: handoff.json)
  --format <fmt>         json | markdown | both (default: json)
  --template <name>      Start from a template
  --no-git               Skip git auto-detection

Examples:
  ahc generate --agent "Donatello" --role engineer --objective "Fix auth bug" --status completed
  ahc generate --template engineer --objective "Refactor API layer"
  ahc validate handoff.json
  ahc view handoff.json
  ahc init engineer
`);
}

function cmdGenerate() {
  const flags = parseFlags(args.slice(1));

  let options = {};

  // Load template as base if specified
  if (flags.template) {
    try {
      const tmpl = loadTemplate(flags.template);
      // Remove template metadata
      delete tmpl._description;
      delete tmpl._template;
      options = { ...tmpl };
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
  }

  // Override with CLI flags
  options.agent = flags.agent || options.agent || process.env.USER || 'unknown';
  options.role = flags.role || options.role;
  options.objective = flags.objective || options.objective || '';
  options.status = flags.status || options.status || 'partial';
  options.session_id = flags['session-id'] || options.session_id;
  options.git_auto = flags['no-git'] ? false : true;
  options.cwd = process.cwd();

  const handoff = generate(options);
  const outputFile = flags.output || 'handoff.json';
  const format = flags.format || 'json';

  if (format === 'json' || format === 'both') {
    fs.writeFileSync(outputFile, JSON.stringify(handoff, null, 2) + '\n');
    console.log(`Written: ${outputFile}`);
  }

  if (format === 'markdown' || format === 'both') {
    const mdFile = format === 'both'
      ? outputFile.replace(/\.json$/, '.md')
      : outputFile.replace(/\.json$/, '') + '.md';
    fs.writeFileSync(mdFile, toMarkdown(handoff) + '\n');
    console.log(`Written: ${mdFile}`);
  }

  // Also print to stdout for piping
  if (!flags.output && format === 'json') {
    // Already written to handoff.json, also show summary
    console.log(`\nHandoff capsule generated (${handoff.status})`);
    if (handoff.files_touched?.length) {
      console.log(`  Files detected: ${handoff.files_touched.length}`);
    }
    if (handoff.context?.git_branch) {
      console.log(`  Branch: ${handoff.context.git_branch}`);
    }
  }
}

function cmdValidate() {
  const file = args[1];
  if (!file) {
    console.error('Usage: ahc validate <file>');
    process.exit(1);
  }

  if (!fs.existsSync(file)) {
    console.error(`File not found: ${file}`);
    process.exit(1);
  }

  let handoff;
  try {
    handoff = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`Invalid JSON: ${e.message}`);
    process.exit(1);
  }

  const result = validate(handoff);
  if (result.valid) {
    console.log(`Valid handoff capsule (v${handoff.version})`);
    process.exit(0);
  } else {
    console.error('Validation errors:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}

function cmdView() {
  const file = args[1];
  if (!file) {
    console.error('Usage: ahc view <file>');
    process.exit(1);
  }

  if (!fs.existsSync(file)) {
    console.error(`File not found: ${file}`);
    process.exit(1);
  }

  let handoff;
  try {
    handoff = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`Invalid JSON: ${e.message}`);
    process.exit(1);
  }

  console.log(toMarkdown(handoff));
}

function cmdTemplates() {
  const templates = listTemplates();
  if (templates.length === 0) {
    console.log('No templates found.');
    return;
  }
  console.log('Available templates:\n');
  for (const t of templates) {
    console.log(`  ${t.name.padEnd(15)} ${t.description}`);
  }
}

function cmdInit() {
  const name = args[1];
  if (!name) {
    console.error('Usage: ahc init <template>');
    process.exit(1);
  }

  try {
    const tmpl = loadTemplate(name);
    delete tmpl._description;
    delete tmpl._template;

    // Fill in timestamp
    tmpl.version = '1.0';
    tmpl.timestamp = new Date().toISOString();
    if (tmpl.agent && !tmpl.agent.name) {
      tmpl.agent.name = process.env.USER || 'unknown';
    }

    const outputFile = 'handoff.json';
    fs.writeFileSync(outputFile, JSON.stringify(tmpl, null, 2) + '\n');
    console.log(`Created ${outputFile} from template "${name}"`);
    console.log('Edit the file to fill in your session details, then validate with: ahc validate handoff.json');
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  }
}

function cmdSchema() {
  const schemaPath = path.join(__dirname, '..', 'schema', 'handoff.schema.json');
  console.log(fs.readFileSync(schemaPath, 'utf8'));
}

// Route commands
switch (command) {
  case 'generate':
  case 'gen':
    cmdGenerate();
    break;
  case 'validate':
  case 'check':
    cmdValidate();
    break;
  case 'view':
  case 'show':
    cmdView();
    break;
  case 'templates':
  case 'list':
    cmdTemplates();
    break;
  case 'init':
    cmdInit();
    break;
  case 'schema':
    cmdSchema();
    break;
  case '--help':
  case '-h':
  case 'help':
  case undefined:
    usage();
    break;
  default:
    console.error(`Unknown command: ${command}`);
    usage();
    process.exit(1);
}
