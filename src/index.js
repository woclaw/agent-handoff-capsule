const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const SCHEMA_PATH = path.join(__dirname, '..', 'schema', 'handoff.schema.json');
const TEMPLATE_DIR = path.join(__dirname, '..', 'templates');

/**
 * Load and return the handoff JSON schema.
 */
function loadSchema() {
  return JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
}

/**
 * Validate a handoff object against the schema.
 * Returns { valid: boolean, errors: string[] }
 */
function validate(handoff) {
  const schema = loadSchema();
  const errors = [];

  // Check required top-level fields
  for (const field of schema.required || []) {
    if (handoff[field] === undefined || handoff[field] === null) {
      errors.push(`Missing required field: "${field}"`);
    }
  }

  // Validate version
  if (handoff.version && handoff.version !== '1.0') {
    errors.push(`Invalid version: "${handoff.version}" (expected "1.0")`);
  }

  // Validate status enum
  const validStatuses = ['completed', 'partial', 'blocked', 'failed'];
  if (handoff.status && !validStatuses.includes(handoff.status)) {
    errors.push(`Invalid status: "${handoff.status}" (expected one of: ${validStatuses.join(', ')})`);
  }

  // Validate timestamp format
  if (handoff.timestamp && isNaN(Date.parse(handoff.timestamp))) {
    errors.push(`Invalid timestamp: "${handoff.timestamp}" (expected ISO 8601)`);
  }

  // Validate agent object
  if (handoff.agent) {
    if (typeof handoff.agent !== 'object') {
      errors.push('"agent" must be an object');
    } else if (!handoff.agent.name) {
      errors.push('Missing required field: "agent.name"');
    }
  }

  // Validate decisions array
  if (handoff.decisions) {
    if (!Array.isArray(handoff.decisions)) {
      errors.push('"decisions" must be an array');
    } else {
      handoff.decisions.forEach((d, i) => {
        if (!d.decision) errors.push(`decisions[${i}]: missing "decision" field`);
      });
    }
  }

  // Validate files_touched array
  if (handoff.files_touched) {
    if (!Array.isArray(handoff.files_touched)) {
      errors.push('"files_touched" must be an array');
    } else {
      const validActions = ['created', 'modified', 'deleted', 'renamed'];
      handoff.files_touched.forEach((f, i) => {
        if (!f.path) errors.push(`files_touched[${i}]: missing "path"`);
        if (!f.action) errors.push(`files_touched[${i}]: missing "action"`);
        else if (!validActions.includes(f.action)) {
          errors.push(`files_touched[${i}]: invalid action "${f.action}"`);
        }
      });
    }
  }

  // Validate next_actions array
  if (handoff.next_actions) {
    if (!Array.isArray(handoff.next_actions)) {
      errors.push('"next_actions" must be an array');
    } else {
      const validPriorities = ['critical', 'high', 'medium', 'low'];
      handoff.next_actions.forEach((a, i) => {
        if (!a.action) errors.push(`next_actions[${i}]: missing "action"`);
        if (a.priority && !validPriorities.includes(a.priority)) {
          errors.push(`next_actions[${i}]: invalid priority "${a.priority}"`);
        }
      });
    }
  }

  // Validate failed_attempts array
  if (handoff.failed_attempts) {
    if (!Array.isArray(handoff.failed_attempts)) {
      errors.push('"failed_attempts" must be an array');
    } else {
      handoff.failed_attempts.forEach((f, i) => {
        if (!f.attempt) errors.push(`failed_attempts[${i}]: missing "attempt"`);
      });
    }
  }

  // Check for unknown top-level fields
  const knownFields = Object.keys(schema.properties || {});
  for (const key of Object.keys(handoff)) {
    if (!knownFields.includes(key)) {
      errors.push(`Unknown field: "${key}"`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Detect git context from the current working directory.
 */
function detectGitContext(cwd) {
  const ctx = {};
  try {
    ctx.git_branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd, encoding: 'utf8' }).trim();
  } catch { /* not a git repo */ }

  try {
    const diffStat = execSync('git diff --stat HEAD', { cwd, encoding: 'utf8' }).trim();
    if (diffStat) {
      ctx.git_diff_summary = diffStat;
    }
  } catch { /* no commits or not git */ }

  try {
    const stagedStat = execSync('git diff --cached --stat', { cwd, encoding: 'utf8' }).trim();
    if (stagedStat) {
      ctx.git_staged_summary = stagedStat;
    }
  } catch { /* ignore */ }

  return ctx;
}

/**
 * Detect files changed in git (staged + unstaged + untracked).
 */
function detectFilesTouched(cwd) {
  const files = [];
  try {
    // Modified files (staged and unstaged)
    const status = execSync('git status --porcelain', { cwd, encoding: 'utf8' }).trim();
    if (!status) return files;

    for (const line of status.split('\n')) {
      if (!line.trim()) continue;
      const code = line.substring(0, 2);
      const filePath = line.substring(3).trim();

      let action = 'modified';
      if (code.includes('A') || code.includes('?')) action = 'created';
      else if (code.includes('D')) action = 'deleted';
      else if (code.includes('R')) action = 'renamed';

      files.push({ path: filePath, action });
    }
  } catch { /* not git */ }
  return files;
}

/**
 * Generate a handoff capsule.
 */
function generate(options = {}) {
  const cwd = options.cwd || process.cwd();

  const handoff = {
    version: '1.0',
    timestamp: new Date().toISOString(),
    agent: {
      name: options.agent || 'unknown',
      ...(options.role && { role: options.role }),
      ...(options.session_id && { session_id: options.session_id }),
    },
    objective: options.objective || '',
    status: options.status || 'partial',
  };

  if (options.decisions && options.decisions.length) {
    handoff.decisions = options.decisions;
  }

  if (options.work_done && options.work_done.length) {
    handoff.work_done = options.work_done;
  }

  // Auto-detect files from git if not provided
  if (options.files_touched && options.files_touched.length) {
    handoff.files_touched = options.files_touched;
  } else if (options.git_auto !== false) {
    const detected = detectFilesTouched(cwd);
    if (detected.length) handoff.files_touched = detected;
  }

  if (options.failed_attempts && options.failed_attempts.length) {
    handoff.failed_attempts = options.failed_attempts;
  }

  if (options.open_risks && options.open_risks.length) {
    handoff.open_risks = options.open_risks;
  }

  if (options.next_actions && options.next_actions.length) {
    handoff.next_actions = options.next_actions;
  }

  // Auto-detect git context
  if (options.git_auto !== false) {
    const gitCtx = detectGitContext(cwd);
    if (Object.keys(gitCtx).length) {
      handoff.context = { ...gitCtx, ...(options.context || {}) };
    }
  }

  if (options.context && !handoff.context) {
    handoff.context = options.context;
  }

  if (options.metadata) {
    handoff.metadata = options.metadata;
  }

  return handoff;
}

/**
 * Render a handoff object as human-readable markdown.
 */
function toMarkdown(handoff) {
  const lines = [];
  lines.push('# Agent Handoff Capsule');
  lines.push('');
  lines.push(`**Date:** ${handoff.timestamp}`);
  lines.push(`**Agent:** ${handoff.agent?.name || 'unknown'}${handoff.agent?.role ? ` (${handoff.agent.role})` : ''}`);
  if (handoff.agent?.session_id) lines.push(`**Session:** ${handoff.agent.session_id}`);
  lines.push(`**Status:** ${handoff.status}`);
  lines.push('');

  lines.push('## Objective');
  lines.push(handoff.objective || '_Not specified_');
  lines.push('');

  if (handoff.decisions?.length) {
    lines.push('## Decisions');
    for (const d of handoff.decisions) {
      lines.push(`- **${d.decision}**`);
      if (d.reasoning) lines.push(`  - Reasoning: ${d.reasoning}`);
      if (d.alternatives_considered?.length) {
        lines.push(`  - Alternatives considered: ${d.alternatives_considered.join(', ')}`);
      }
    }
    lines.push('');
  }

  if (handoff.work_done?.length) {
    lines.push('## Work Done');
    for (const w of handoff.work_done) {
      lines.push(`- ${w}`);
    }
    lines.push('');
  }

  if (handoff.files_touched?.length) {
    lines.push('## Files Touched');
    for (const f of handoff.files_touched) {
      lines.push(`- \`${f.path}\` (${f.action})${f.summary ? ' — ' + f.summary : ''}`);
    }
    lines.push('');
  }

  if (handoff.failed_attempts?.length) {
    lines.push('## Failed Attempts');
    for (const f of handoff.failed_attempts) {
      lines.push(`- ${f.attempt}${f.reason ? ' — ' + f.reason : ''}`);
    }
    lines.push('');
  }

  if (handoff.open_risks?.length) {
    lines.push('## Open Risks');
    for (const r of handoff.open_risks) {
      lines.push(`- ${r}`);
    }
    lines.push('');
  }

  if (handoff.next_actions?.length) {
    lines.push('## Next Actions');
    for (const a of handoff.next_actions) {
      const priority = a.priority ? `[${a.priority}]` : '';
      const assignee = a.assignee ? ` → ${a.assignee}` : '';
      lines.push(`- ${priority} ${a.action}${assignee}`.trim());
    }
    lines.push('');
  }

  if (handoff.context) {
    lines.push('## Context');
    if (handoff.context.git_branch) lines.push(`- **Branch:** ${handoff.context.git_branch}`);
    if (handoff.context.git_diff_summary) {
      lines.push('- **Git diff:**');
      lines.push('  ```');
      lines.push('  ' + handoff.context.git_diff_summary.split('\n').join('\n  '));
      lines.push('  ```');
    }
    if (handoff.context.environment_notes) lines.push(`- **Environment:** ${handoff.context.environment_notes}`);
    if (handoff.context.dependencies?.length) {
      lines.push(`- **Dependencies:** ${handoff.context.dependencies.join(', ')}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Load a template by name.
 */
function loadTemplate(name) {
  const templatePath = path.join(TEMPLATE_DIR, `${name}.json`);
  if (!fs.existsSync(templatePath)) {
    const available = fs.readdirSync(TEMPLATE_DIR)
      .filter(f => f.endsWith('.json'))
      .map(f => f.replace('.json', ''));
    throw new Error(`Template "${name}" not found. Available: ${available.join(', ')}`);
  }
  return JSON.parse(fs.readFileSync(templatePath, 'utf8'));
}

/**
 * List available templates.
 */
function listTemplates() {
  if (!fs.existsSync(TEMPLATE_DIR)) return [];
  return fs.readdirSync(TEMPLATE_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      const t = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, f), 'utf8'));
      return { name: f.replace('.json', ''), description: t._description || '' };
    });
}

module.exports = { validate, generate, toMarkdown, loadSchema, loadTemplate, listTemplates, detectGitContext, detectFilesTouched };
