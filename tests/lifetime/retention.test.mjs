import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const probe = fileURLToPath(new URL('./probe.mjs', import.meta.url));
const entry = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

// V8-specific ownership path diagnostic, not an assertion about all live
// objects or GC scheduling. Follow own data, closure contexts and backing
// storage, excluding prototype/runtime metadata and weak/shortcut edges.
function ownershipPaths(snapshot) {
  const { nodes, edges, strings } = snapshot;
  const meta = snapshot.snapshot.meta;
  const nf = meta.node_fields.length, ef = meta.edge_fields.length;
  const field = (fields, name) => {
    const index = fields.indexOf(name);
    assert.notEqual(index, -1, `unsupported V8 heap snapshot schema: ${name}`);
    return index;
  };
  const nt = field(meta.node_fields, 'type'), nn = field(meta.node_fields, 'name');
  const ne = field(meta.node_fields, 'edge_count');
  const et = field(meta.edge_fields, 'type'), en = field(meta.edge_fields, 'name_or_index');
  const to = field(meta.edge_fields, 'to_node');
  const nodeType = i => meta.node_types[nt][nodes[i + nt]];
  const nodeName = i => strings[nodes[i + nn]];
  const offsets = [], roots = [], markers = [], unrelated = [];
  let offset = 0;
  for (let i = 0; i < nodes.length; i += nf) {
    offsets.push(offset);
    offset += nodes[i + ne] * ef;
    if (nodeType(i) !== 'object') continue;
    if (nodeName(i) === 'PalmAuditLiveRoot') roots.push(i);
    if (nodeName(i) === 'PalmAuditRetainedResource') markers.push(i);
    if (nodeName(i) === 'PalmAuditUnrelatedResource') unrelated.push(i);
  }
  assert.equal(offset, edges.length);
  assert.equal(roots.length, 1, 'unique live handle root');
  assert.equal(unrelated.length, 1, 'unique unrelated live marker');
  const allowed = (kind, name, source) => {
    if (kind === 'property') return name !== '__proto__';
    if (kind === 'context' || kind === 'element') return true;
    const type = nodeType(source), context = nodeName(source) === 'system / Context';
    if (kind === 'hidden') return context || type === 'array';
    if (kind !== 'internal') return false;
    return (type === 'closure' && name === 'context') ||
      ['table', 'properties', 'elements'].includes(name) ||
      (type === 'array' && /^\d+$/.test(name));
  };
  const queue = [...roots], visited = new Map([[roots[0], null]]);
  for (let k = 0; k < queue.length; k++) {
    const source = queue[k], start = offsets[source / nf];
    for (let i = start; i < start + nodes[source + ne] * ef; i += ef) {
      const kind = meta.edge_types[et][edges[i + et]];
      const name = kind === 'element' || kind === 'hidden' ? String(edges[i + en]) : strings[edges[i + en]];
      const target = edges[i + to];
      if (!visited.has(target) && allowed(kind, name, source)) {
        visited.set(target, { source, kind, name }); queue.push(target);
      }
    }
  }
  assert.ok(!visited.has(unrelated[0]), 'unrelated global object is not owned by the public handle');
  const retained = markers.filter(marker => visited.has(marker));
  const path = [];
  for (let i = retained[0]; i !== undefined && visited.get(i);) {
    const { source, kind, name } = visited.get(i);
    path.unshift(`${nodeType(source)}:${nodeName(source)} --${kind}:${name}--> ${nodeType(i)}:${nodeName(i)}`);
    i = source;
  }
  return { retained: retained.length, totalMarkers: markers.length, path };
}

function capture(directory, mode, state, count) {
  const filename = join(directory, `${mode}-${state}-${count}.heapsnapshot`);
  const child = spawnSync(process.execPath, ['--expose-gc', probe, entry, mode, state, filename, String(count)], {
    encoding: 'utf8', timeout: 60000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  return ownershipPaths(JSON.parse(readFileSync(filename, 'utf8')));
}

for (const mode of ['cleanup', 'forms']) test(`${mode}: released resources have no owning handle path in V8`, () => {
  const directory = mkdtempSync(join(tmpdir(), 'palm-core-lifetime-'));
  try {
    for (const count of [64, 1024]) {
      const pending = capture(directory, mode, 'pending', count);
      // A parser/runtime change that hides legitimate owning paths fails the
      // positive control, rather than producing a misleading green result.
      assert.equal(pending.retained, count, `positive ownership control (${count})`);
      const released = capture(directory, mode, 'released', count);
      console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, mode, count, pending, released }));
      assert.equal(released.retained, 0, `owning path after release: ${released.path.join(' / ')}`);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
