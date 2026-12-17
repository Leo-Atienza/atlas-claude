// Option-order permutation for permute votes in mcp-servers/local-agent (v10.22, harvest
// finding 37). Re-asking a classifier with its options reordered shows position bias that
// a confidence score misses (laya's OptionStabilityHook, NandhaKishorM/laya, Apache-2.0;
// re-implemented, no code copied).
'use strict';

// Permutation i of a list: 0 = as given, odd = reversed, then rotations, so k samples put
// each option in different positions.
function permuted(list, i) {
  const r = i % 2 ? [...list].reverse() : [...list];
  const n = Math.floor(i / 2) % Math.max(1, r.length);
  return [...r.slice(n), ...r.slice(0, n)];
}

// Reorders the user message's `Categories: [...]` list and a schema enum on `category`.
function permuteOptions(messages, format, i) {
  const msgs = messages.map((m) => (m.role === 'user' && typeof m.content === 'string'
    ? { ...m, content: m.content.replace(/(Categories:\s*\[)([^\]]+)(\])/i, (_, a, list, b) => a + permuted(list.split(',').map((x) => x.trim()), i).join(', ') + b) }
    : m));
  const cat = format && format.properties && format.properties.category;
  const fmt = cat && Array.isArray(cat.enum) ? { ...format, properties: { ...format.properties, category: { ...cat, enum: permuted(cat.enum, i) } } } : format;
  return { msgs, fmt };
}

module.exports = { permuted, permuteOptions };
