'use strict';

/**
 * Canonical validator manifest — the SINGLE source of truth for both
 * scripts/system-doctor.js (the scoreboard) and scripts/system-snapshot.js
 * (the ground-truth cache). Add or remove validators HERE only; both
 * consumers iterate this list, so they can never again drift apart.
 *
 * Each entry: { id, file, args? }. Only validators that need a flag to emit
 * JSON carry `args` (the rest emit JSON to stdout by default).
 */
module.exports = [
  { id: 'skill-counts',        file: 'validate-skill-counts.js',        args: ['--json'] },
  { id: 'cross-listed-skills', file: 'validate-cross-listed-skills.js' },
  { id: 'archive-counts',      file: 'validate-archive-counts.js' },
  { id: 'symlinks',            file: 'validate-symlinks.js' },
  { id: 'archive-manifest',    file: 'validate-archive-manifest.js' },
  { id: 'commands',            file: 'validate-commands.js' },
  { id: 'hooks',               file: 'validate-hooks.js' },
  { id: 'knowledge',           file: 'validate-knowledge.js' },
  { id: 'skill-collisions',    file: 'validate-skill-collisions.js' },
  { id: 'references',          file: 'validate-references.js' },
  { id: 'systems',             file: 'validate-systems.js' },
  { id: 'agents',              file: 'validate-agents.js' },
  { id: 'brain-coverage',      file: 'validate-brain-coverage.js' },
  { id: 'proposals',           file: 'validate-proposals.js' },
  { id: 'capabilities',        file: 'validate-capabilities.js' },
  // 2026-11-06 (audit F7): relative markdown links inside skills — validate-references skips skills/.
  { id: 'skill-links',         file: 'validate-skill-links.js' },
  // 2026-12-17 (WP0.3): the one validator that calls out to the network. Offline = "unknown", exit 0.
  { id: 'cli-version',         file: 'validate-cli-version.js' },
  // 2026-11-06 (audit F15): doc counts vs the ground-truth snapshot. Read-only; NEVER pass
  // --regen here — it runs system-snapshot.js, which runs this manifest (recursion).
  // afterSnapshot: it compares the docs to the snapshot ON DISK, so system-snapshot.js must run it
  // after writing the new one, or its recorded verdict is one generation behind (2026-11-13).
  { id: 'sync-counts',         file: 'sync-counts.js',                 args: ['--check', '--json'], afterSnapshot: true },
];
