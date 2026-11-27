// Deterministic layered layout for the concept graph: prerequisites on the left, dependents to the right.
// Pure function; the same input always gives the same coordinates.

/**
 * @param {{id:number, label?:string}[]} nodes
 * @param {{from:number, to:number}[]} edges  from = prerequisite, to = concept that needs it
 * @param {{width?:number, height?:number, margin?:number}} opts
 * @returns {Map<number, {x:number, y:number}>}
 */
export function layout(nodes, edges, { width = 960, height = 560, margin = 60 } = {}) {
  const out = new Map();
  if (!nodes.length) return out;
  const ids = nodes.map(n => n.id).sort((a, b) => a - b);
  const label = new Map(nodes.map(n => [n.id, String(n.label || '')]));
  const known = new Set(ids);
  const prereqs = new Map(ids.map(id => [id, []]));
  const dependents = new Map(ids.map(id => [id, []]));
  for (const e of edges) {
    if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue;
    prereqs.get(e.to).push(e.from);
    dependents.get(e.from).push(e.to);
  }

  // Longest-path depth via Kahn's algorithm; nodes caught in a cycle keep the depth reached so far.
  const depth = new Map(ids.map(id => [id, 0]));
  const indegree = new Map(ids.map(id => [id, prereqs.get(id).length]));
  const queue = ids.filter(id => indegree.get(id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const d of dependents.get(id)) {
      depth.set(d, Math.max(depth.get(d), depth.get(id) + 1));
      indegree.set(d, indegree.get(d) - 1);
      if (indegree.get(d) === 0) queue.push(d);
    }
  }
  const maxDepth = Math.max(...depth.values());
  const innerW = width - 2 * margin;
  // Grow vertically when one layer holds many concepts so circles and labels never overlap (~95 px per node)
  const layerSize = new Map();
  for (const id of ids) layerSize.set(depth.get(id), (layerSize.get(depth.get(id)) || 0) + 1);
  const innerH = Math.max(height, Math.max(...layerSize.values()) * 95 + 2 * margin) - 2 * margin;

  if (maxDepth === 0) {
    // No prerequisite structure: a grid with roughly the canvas aspect ratio.
    const sorted = [...ids].sort((a, b) => label.get(a).localeCompare(label.get(b)) || a - b);
    const cols = Math.max(1, Math.ceil(Math.sqrt((sorted.length * innerW) / innerH)));
    const rows = Math.ceil(sorted.length / cols);
    sorted.forEach((id, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out.set(id, {
        x: Math.round(margin + ((c + 0.5) * innerW) / cols),
        y: Math.round(margin + ((r + 0.5) * innerH) / rows),
      });
    });
    return out;
  }

  const layers = Array.from({ length: maxDepth + 1 }, () => []);
  for (const id of ids) layers[depth.get(id)].push(id);
  const rank = new Map();
  layers.forEach((layer, d) => {
    // Order each layer by the average position of its prerequisites (fewer edge crossings), then by label.
    const bary = id => {
      const ps = prereqs.get(id).filter(p => rank.has(p));
      return ps.length ? ps.reduce((s, p) => s + rank.get(p), 0) / ps.length : Infinity;
    };
    layer.sort((a, b) => {
      const ba = bary(a);
      const bb = bary(b);
      if (ba !== bb) return ba === Infinity ? 1 : bb === Infinity ? -1 : ba - bb;
      return label.get(a).localeCompare(label.get(b)) || a - b;
    });
    layer.forEach((id, i) => {
      rank.set(id, (i + 0.5) / layer.length);
      out.set(id, {
        x: Math.round(margin + (d * innerW) / maxDepth),
        y: Math.round(margin + ((i + 0.5) * innerH) / layer.length),
      });
    });
  });
  return out;
}
