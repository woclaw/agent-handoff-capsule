# Agent Handoff Capsule (AHC)

Structured handoff files for AI agent sessions. Capture objectives, decisions, failures, and next actions so the next agent (or human) picks up without context loss.

## The Problem

When AI agents hand off work — between sessions, between agents, or to humans — critical context evaporates: what was tried, what failed, what decisions were made and why, what needs to happen next. AHC gives this a standard format.

## Install

```bash
npm install -g agent-handoff-capsule
```

Or use directly with npx:

```bash
npx agent-handoff-capsule generate --agent "Claude" --objective "Fix auth bug"
```

## Usage

### Generate a handoff capsule

```bash
# Basic — auto-detects git context
ahc generate --agent "Donatello" --role engineer --objective "Refactor API layer" --status completed

# From a template
ahc generate --template engineer --objective "Fix auth bug" --status partial

# Output as markdown too
ahc generate --agent "Bot" --objective "Research caching" --format both
```

### Validate a handoff file

```bash
ahc validate handoff.json
```

### View as readable markdown

```bash
ahc view handoff.json
```

### Start from a template

```bash
ahc init engineer    # Creates handoff.json from the engineer template
ahc init researcher  # Research session template
ahc init writer      # Writing/docs session template
ahc init debug       # Debugging session template
```

### Print the schema

```bash
ahc schema
```

## Programmatic API

```js
const { generate, validate, toMarkdown, loadTemplate } = require('agent-handoff-capsule');

// Generate a capsule
const handoff = generate({
  agent: 'Claude',
  role: 'engineer',
  objective: 'Ship the feature',
  status: 'completed',
  decisions: [{ decision: 'Used SQLite', reasoning: 'No server needed' }],
  work_done: ['Built API endpoints', 'Added tests'],
  next_actions: [{ action: 'Deploy to staging', priority: 'high' }],
});

// Validate
const { valid, errors } = validate(handoff);

// Render as markdown
const md = toMarkdown(handoff);
```

## Schema

A handoff capsule contains:

| Field | Required | Description |
|-------|----------|-------------|
| `version` | Yes | Schema version (`"1.0"`) |
| `timestamp` | Yes | ISO 8601 timestamp |
| `agent` | Yes | `{ name, role?, session_id? }` |
| `objective` | Yes | What the session aimed to accomplish |
| `status` | Yes | `completed`, `partial`, `blocked`, or `failed` |
| `decisions` | No | Key decisions with reasoning and alternatives |
| `work_done` | No | List of actions taken |
| `files_touched` | No | Files created/modified/deleted (auto-detected from git) |
| `failed_attempts` | No | What was tried and didn't work |
| `open_risks` | No | Known risks for the next agent |
| `next_actions` | No | What needs to happen next, with priority and assignee |
| `context` | No | Git branch, diff summary, environment notes, dependencies |
| `metadata` | No | Arbitrary key-value data |

## Example Output

```json
{
  "version": "1.0",
  "timestamp": "2026-03-15T12:00:00.000Z",
  "agent": { "name": "Donatello", "role": "engineer" },
  "objective": "Fix authentication timeout bug",
  "status": "completed",
  "decisions": [
    {
      "decision": "Increased token TTL from 15m to 1h",
      "reasoning": "Users were getting logged out during normal workflows",
      "alternatives_considered": ["Refresh token rotation", "Silent re-auth"]
    }
  ],
  "work_done": [
    "Root-caused timeout to short JWT TTL",
    "Updated auth config",
    "Added integration test for token expiry"
  ],
  "files_touched": [
    { "path": "src/auth/config.js", "action": "modified", "summary": "TTL 15m → 1h" },
    { "path": "test/auth.test.js", "action": "modified", "summary": "Added expiry test" }
  ],
  "failed_attempts": [
    { "attempt": "Tried refresh token rotation", "reason": "Would require client-side changes" }
  ],
  "next_actions": [
    { "action": "Monitor error rates after deploy", "priority": "high", "assignee": "oncall" },
    { "action": "Consider refresh tokens for v2", "priority": "low" }
  ],
  "context": {
    "git_branch": "fix/auth-timeout",
    "environment_notes": "Node 20, Express 4"
  }
}
```

## Features

- **Zero dependencies** — just Node.js ≥18
- **Git auto-detection** — automatically captures branch, diff stats, and changed files
- **Schema validation** — validate any handoff file against the JSON Schema
- **Templates** — start from role-specific templates (engineer, researcher, writer, debug)
- **Dual output** — JSON for machines, markdown for humans
- **Programmatic API** — use as a library in your agent orchestration

## License

MIT
