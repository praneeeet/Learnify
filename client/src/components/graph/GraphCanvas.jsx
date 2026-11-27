// SVG knowledge graph: wheel / pinch zoom, drag-to-pan, drag nodes (PATCH on drop), keyboard navigation.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import { IconButton, masteryTone } from '../ui';

const MIN_K = 0.15;
const MAX_K = 4;
const clampK = k => Math.min(MAX_K, Math.max(MIN_K, k));
export const nodeRadius = n => 16 + Math.min(14, Math.sqrt(Math.max(0, n.evidenceCount || 0)) * 3);
const short = (s, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Props: nodes, edges, selectedId, onSelect(id), onMove(id, x, y) → Promise, focusRequest {id, n}
 */
export default function GraphCanvas({ nodes, edges, selectedId, onSelect, onMove, focusRequest }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [overrides, setOverrides] = useState({});
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const [focused, setFocused] = useState(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const [dragging, setDragging] = useState(false);

  // Server positions win again whenever the node list changes (e.g. after a successful PATCH)
  useEffect(() => { setOverrides({}); }, [nodes]);

  const pos = useMemo(() => {
    const m = {};
    nodes.forEach((n, i) => {
      const o = overrides[n.id];
      m[n.id] = o || (n.x != null && n.y != null ? { x: Number(n.x), y: Number(n.y) } : { x: (i % 6) * 170, y: Math.floor(i / 6) * 130 });
    });
    return m;
  }, [nodes, overrides]);
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const ps = Object.values(posRef.current);
    if (!ps.length || !size.w) return;
    const minX = Math.min(...ps.map(p => p.x)) - 60;
    const maxX = Math.max(...ps.map(p => p.x)) + 60;
    const minY = Math.min(...ps.map(p => p.y)) - 50;
    const maxY = Math.max(...ps.map(p => p.y)) + 70;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const k = clampK(Math.min(size.w / bw, size.h / bh, 1.6));
    setView({ k, x: (size.w - bw * k) / 2 - minX * k, y: (size.h - bh * k) / 2 - minY * k });
  }, [size.w, size.h]);

  const centerOn = useCallback(id => {
    const p = posRef.current[id];
    if (!p || !size.w) return;
    setView(v => {
      const k = Math.max(v.k, 1);
      return { k, x: size.w / 2 - p.x * k, y: size.h / 2 - p.y * k };
    });
  }, [size.w, size.h]);

  // Fit when the set of nodes changes (first load, subject filter, add/delete); then honour focus requests
  const idsKey = nodes.map(n => n.id).join(',');
  const fittedKey = useRef(null);
  const handledFocus = useRef(null);
  useEffect(() => {
    if (!size.w) return;
    if (fittedKey.current !== idsKey) {
      fittedKey.current = idsKey;
      fit();
      handledFocus.current = null;
    }
    if (focusRequest && handledFocus.current !== focusRequest.n && posRef.current[focusRequest.id]) {
      handledFocus.current = focusRequest.n;
      centerOn(focusRequest.id);
    }
  }, [idsKey, size.w, fit, centerOn, focusRequest]);

  const zoomAt = useCallback((factor, cx, cy) => {
    setView(v => {
      const k = clampK(v.k * factor);
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }, []);

  // Wheel zoom needs a non-passive listener to prevent page scroll
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = e => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const local = (x, y) => {
    const r = svgRef.current.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };

  const onPointerDown = e => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    svgRef.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { type: 'pinch', dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1, view0: viewRef.current, mid0: local((a.x + b.x) / 2, (a.y + b.y) / 2) };
      return;
    }
    const nodeEl = e.target.closest?.('[data-node-id]');
    if (nodeEl) {
      const id = Number(nodeEl.getAttribute('data-node-id'));
      gesture.current = { type: 'node', id, start: { x: e.clientX, y: e.clientY }, origin: posRef.current[id], moved: false };
    } else {
      gesture.current = { type: 'pan', start: { x: e.clientX, y: e.clientY }, view0: viewRef.current, moved: false };
    }
  };

  const onPointerMove = e => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.type === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const k = clampK(g.view0.k * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist0));
      const m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      const gx = (g.mid0.x - g.view0.x) / g.view0.k;
      const gy = (g.mid0.y - g.view0.y) / g.view0.k;
      setView({ k, x: m.x - gx * k, y: m.y - gy * k });
      return;
    }
    const dx = e.clientX - g.start.x;
    const dy = e.clientY - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    if (!g.moved) { g.moved = true; setDragging(true); }
    if (g.type === 'node' && g.origin) {
      const k = viewRef.current.k;
      setOverrides(o => ({ ...o, [g.id]: { x: g.origin.x + dx / k, y: g.origin.y + dy / k } }));
    } else if (g.type === 'pan') {
      setView(v => ({ ...v, x: g.view0.x + dx, y: g.view0.y + dy }));
    }
  };

  const endPointer = (e, cancelled) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.type === 'pinch') {
      if (pointers.current.size === 0) gesture.current = null;
      else gesture.current = { type: 'idle' };
      return;
    }
    if (pointers.current.size === 0) gesture.current = null;
    setDragging(false);
    if (!g || cancelled) return;
    if (g.type === 'node') {
      if (g.moved) {
        const p = overridesRef.current[g.id];
        if (p) {
          Promise.resolve(onMove?.(g.id, Math.round(p.x), Math.round(p.y))).catch(() => {
            setOverrides(o => { const n = { ...o }; delete n[g.id]; return n; });
          });
        }
      } else {
        onSelect(g.id);
      }
    }
  };

  const onKeyDown = e => {
    if (e.target.closest?.('[data-node-id]') && (e.key === 'Enter' || e.key === ' ')) return; // handled by node
    const c = { x: size.w / 2, y: size.h / 2 };
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(1.2, c.x, c.y); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAt(1 / 1.2, c.x, c.y); }
    else if (e.key === '0') { e.preventDefault(); fit(); }
    else if (e.target === svgRef.current && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = 50;
      const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      setView(v => ({ ...v, x: v.x + d[0], y: v.y + d[1] }));
    }
  };

  const ensureVisible = id => {
    const p = posRef.current[id];
    const v = viewRef.current;
    if (!p || !size.w) return;
    const sx = p.x * v.k + v.x;
    const sy = p.y * v.k + v.y;
    if (sx < 30 || sx > size.w - 30 || sy < 30 || sy > size.h - 40) centerOn(id);
  };

  const neighbours = useMemo(() => {
    if (!selectedId) return null;
    const s = new Set([selectedId]);
    edges.forEach(e => {
      if (e.from === selectedId) s.add(e.to);
      if (e.to === selectedId) s.add(e.from);
    });
    return s;
  }, [selectedId, edges]);

  const byId = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  // Tab order: top-to-bottom, left-to-right
  const ordered = useMemo(() => [...nodes].sort((a, b) => (pos[a.id].y - pos[b.id].y) || (pos[a.id].x - pos[b.id].x)), [nodes, pos]);

  return (
    <div ref={wrapRef} className="relative w-full h-[62vh] min-h-[360px] rounded-3xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      style={{ backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.25) 1px, transparent 1px)', backgroundSize: '22px 22px' }}>
      <svg ref={svgRef} width={size.w || '100%'} height={size.h || '100%'} tabIndex={0} role="group"
        aria-label="Knowledge graph. Tab through concepts, Enter opens details. Plus and minus zoom, 0 fits, arrow keys pan."
        className={`block select-none focus-visible:outline-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={e => endPointer(e, false)} onPointerCancel={e => endPointer(e, true)} onKeyDown={onKeyDown}>
        <defs>
          <marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-slate-300 dark:fill-slate-600" />
          </marker>
          <marker id="graph-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#3555F5" />
          </marker>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <g aria-hidden>
            {edges.map(e => {
              const a = pos[e.from];
              const b = pos[e.to];
              const na = byId.get(e.from);
              const nb = byId.get(e.to);
              if (!a || !b || !na || !nb) return null;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const len = Math.hypot(dx, dy);
              const ra = nodeRadius(na);
              const rb = nodeRadius(nb) + 3;
              if (len < ra + rb + 2) return null;
              const ux = dx / len;
              const uy = dy / len;
              const active = selectedId && (e.from === selectedId || e.to === selectedId);
              const dim = neighbours && !active;
              return (
                <line key={e.id ?? `${e.from}-${e.to}`} x1={a.x + ux * ra} y1={a.y + uy * ra} x2={b.x - ux * rb} y2={b.y - uy * rb}
                  strokeWidth={active ? 2 : 1.5} markerEnd={`url(#${active ? 'graph-arrow-active' : 'graph-arrow'})`}
                  className={active ? '' : 'stroke-slate-300 dark:stroke-slate-600'} stroke={active ? '#3555F5' : undefined}
                  opacity={dim ? 0.3 : 1} />
              );
            })}
          </g>
          {ordered.map(n => {
            const p = pos[n.id];
            const r = nodeRadius(n);
            const t = masteryTone(n.mastery ?? 0, n.evidenceCount ?? 0);
            const selected = n.id === selectedId;
            const dim = neighbours && !neighbours.has(n.id);
            return (
              <g key={n.id} data-node-id={n.id} transform={`translate(${p.x},${p.y})`} tabIndex={0} role="button"
                aria-label={`${n.label}${n.subjectName ? `, ${n.subjectName}` : ''}: ${t.label}${n.evidenceCount ? `, mastery ${Math.round(n.mastery ?? 0)}%` : ''}`}
                aria-pressed={selected}
                className="cursor-pointer focus:outline-none" opacity={dim ? 0.35 : 1}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.id); } }}
                onFocus={() => { setFocused(n.id); if (!pointers.current.size) ensureVisible(n.id); }} onBlur={() => setFocused(f => (f === n.id ? null : f))}>
                <title>{n.label}</title>
                {(selected || focused === n.id) && (
                  <circle r={r + 6} fill="none" stroke="#3555F5" strokeWidth={selected ? 3 : 2} strokeDasharray={selected ? undefined : '4 3'} />
                )}
                <circle r={r} fill={t.color} className="stroke-white dark:stroke-slate-900" strokeWidth={3} />
                {n.evidenceCount > 0 && (
                  <text textAnchor="middle" dy="0.35em" fontSize={11} fontWeight={700} fill="#fff" pointerEvents="none">{Math.round(n.mastery ?? 0)}</text>
                )}
                <text y={r + 15} textAnchor="middle" fontSize={12} fontWeight={600} pointerEvents="none"
                  className="fill-slate-700 dark:fill-slate-200 stroke-white dark:stroke-slate-900" strokeWidth={4} style={{ paintOrder: 'stroke' }}>
                  {short(n.label)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="absolute top-3 right-3 flex flex-col gap-1 bg-white/90 dark:bg-slate-800/90 rounded-2xl p-1 shadow-sm border border-slate-200 dark:border-slate-700">
        <IconButton icon={ZoomIn} label="Zoom in" onClick={() => zoomAt(1.25, size.w / 2, size.h / 2)} />
        <IconButton icon={ZoomOut} label="Zoom out" onClick={() => zoomAt(1 / 1.25, size.w / 2, size.h / 2)} />
        <IconButton icon={Maximize} label="Fit to screen" onClick={fit} />
      </div>
      <p className="absolute bottom-2 left-3 text-[11px] text-slate-400 pointer-events-none hidden sm:block">
        Drag to pan · scroll or pinch to zoom · drag a concept to move it
      </p>
    </div>
  );
}
