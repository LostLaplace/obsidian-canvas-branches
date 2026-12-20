const { Plugin, PluginSettingTab, Notice, editorInfoField, Platform, setIcon, ItemView } = require("obsidian");
const { ViewPlugin } = require("@codemirror/view");

const defaults = { direction: "both", autoLayout: true, dragBranch: true, autoFit: true, keys: true, guide: true, maps: [], flexibleArrows: true };

// Keep the pinned guide and the settings reference in sync.
function shortcuts(options, mac) {
  const mod = mac ? "⌘" : "Ctrl";
  return [
    ["Tab", "Child", "Add a child to the selected card"],
    ["Enter", "Sibling / new", "Add a sibling, or a standalone card with nothing selected"],
    ["Space", "Edit text", "Tap Space to keep typing in the selected card. " + (mac ? "⌘E" : "Ctrl E") + " and F2 also work. Hold Space and drag to pan."],
    ["←↑↓→", "Navigate", "Select the nearest card in that direction"],
    [mac ? "⇧ + arrows" : "Shift + arrows", "Move branch", "Shift + arrow keys move the whole branch"],
    ["B", "Select branch", "Select the card and its descendants"],
    [mac ? "⌘↵" : "Ctrl Enter", "Child (typing)", "Add a child while editing", true],
    [mac ? "⇧⌘↵" : "Ctrl Shift Enter", "Sibling (typing)", "Add a sibling while editing", true],
    ["Esc", "Finish editing", "Finish editing and keep the card selected", true],
    ["A", "Auto layout", "Switch the tree between auto layout and free-form"],
    ["S", "One / both sides", "Switch the tree between one side and balanced on both sides"],
    ["T", "Tidy branch", "Fit the cards to their text and arrange this branch once"],
    ["M", "Map colors", "Toggle Mind Map colors and connected image paste on this canvas"],
    ["C", "Comment", "Switch a text card between comment and regular text"],
    [mac ? "⇧C" : "Shift C", "Add comment", "Attach an italic comment to the selected card"],
    [mac ? "⌘V" : "Ctrl V", "Image in map", "In Mind Map mode, paste a screenshot on a selected topic to attach it"],
    options.dragBranch
      ? [mod + " drag", "One card", "Drag moves a branch. Hold " + mod + " to move just one card."]
      : ["Shift drag", "Move branch", "Hold Shift while dragging to move a branch"]
  ];
}

function renderGuide(el, options, toggleMap) {
  el.empty();
  el.hidden = !options.guide || !options.keys;
  if (el.hidden) return;
  const grid = el.createDiv("cb-shortcuts");
  for (const [key, label, title, typing] of shortcuts(options, Platform.isMacOS)) {
    const item = grid.createEl(key === "M" ? "button" : "span", { cls: "cb-shortcut", attr: { title } });
    if (key === "M") {
      item.addClass("cb-map-key");
      item.setAttribute("aria-pressed", String(!!el.parentElement.querySelector(".canvas-wrapper.cb-map")));
      item.addEventListener("mousedown", e => e.preventDefault());
      item.addEventListener("click", toggleMap);
    }
    if (typing) item.addClass("cb-typing");
    item.createEl("kbd", { text: key });
    item.createSpan({ text: label });
  }
}
const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" };
const arrows = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" };
const vertical = side => side === "top" || side === "bottom";
const sign = side => side === "left" || side === "top" ? -1 : 1;
const gap = 40, levelGap = 100;
const isText = n => typeof n?.text === "string" && n.getData?.().type === "text";
const single = c => {
  const node = c.selection.size === 1 && c.selection.values().next().value;
  return node && c.nodes.get(node.id) === node ? node : null;
};
function graph(c) {
  const out = new Map(), incoming = new Map();
  for (const edge of c.edges.values()) {
    let { from, to } = edge;
    if (from.end === "arrow" && to.end === "none") [from, to] = [to, from];
    if (!c.nodes.has(from.node.id) || !c.nodes.has(to.node.id) || from.node === to.node) continue;
    const link = { parent: from.node, child: to.node, side: from.side, edge };
    if (!out.has(from.node)) out.set(from.node, []);
    out.get(from.node).push(link);
    if (!incoming.has(to.node)) incoming.set(to.node, link);
  }
  function branch(root) {
    const seen = new Set([root]);
    for (const node of seen) {
      for (const { child } of out.get(node) || []) seen.add(child);
    }
    return seen;
  }
  function rootOf(node) {
    const seen = new Set();
    while (incoming.has(node) && !seen.has(node)) {
      seen.add(node);
      node = incoming.get(node).parent;
    }
    return node;
  }
  return { out, incoming, branch, rootOf };
}

// Shortest directed distance from a root. An isolated cycle gets one
// deterministic starting point so dragging cards never changes their colors.
function depths(c, g) {
  const result = new Map(), queue = [];
  function visit(node, depth) {
    if (result.has(node)) return;
    result.set(node, depth);
    queue.push(node);
  }
  for (const n of c.nodes.values()) if (!g.incoming.has(n)) visit(n, 0);
  let cursor = 0;
  function walk() {
    while (cursor < queue.length) {
      const n = queue[cursor++];
      for (const { child } of g.out.get(n) || []) visit(child, result.get(n) + 1);
    }
  }
  walk();
  for (const n of [...c.nodes.values()].filter(n => !result.has(n)).sort((a,b) => String(a.id).localeCompare(String(b.id)))) {
    visit(n, 0);
    walk();
  }
  return result;
}

function decorate(c, enabled) {
  c.wrapperEl.classList.toggle("cb-map", enabled);
  c.view.containerEl.querySelector(".cb-map-key")?.setAttribute("aria-pressed", String(enabled));
  const g = enabled && graph(c);
  const levels = enabled && depths(c, g);
  function paint(el, depth) {
    if (!el) return;
    if (depth == null) el.removeAttribute("data-cb-depth");
    else if (el.dataset.cbDepth !== String(Math.min(4, depth)))
      el.dataset.cbDepth = String(Math.min(4, depth));
  }
  for (const n of c.nodes.values()) {
    const data = typeof n.text === "string" && n.getData();
    const text = data?.type === "text";
    n.nodeEl.classList.toggle("cb-text", text);
    n.nodeEl.classList.toggle("cb-comment", text && data.canvasBranchesComment === true);
    if (text) syncScroll(n);
    else n.nodeEl.classList.remove("cb-scrollable");
    paint(n.nodeEl, enabled && text && !n.color ? levels.get(n) : null);
  }
  for (const edge of c.edges.values()) {
    const child = edge.from.end === "arrow" && edge.to.end === "none" ? edge.from.node : edge.to.node;
    const depth = enabled && !edge.color ? levels.get(child) : null;
    paint(edge.lineGroupEl, depth);
    paint(edge.lineEndGroupEl, depth);
  }
}

// Patch only this Canvas instance, preserving any methods installed by other plugins.
function wrap(c, name, make) {
  const own = Object.hasOwn(c, name), original = c[name];
  if (typeof original !== "function") return () => {};
  const wrapped = make(original.bind(c));
  c[name] = wrapped;
  return () => {
    if (c[name] !== wrapped) return;
    if (own) c[name] = original;
    else delete c[name];
  };
}

// Choose the two ports together. A side can only point into the gap
// between cards. Diagonal neighbors can use a quarter turn.
function arrowSides(a, b, start, end) {
  const dx = b.x + b.width / 2 - a.x - a.width / 2;
  const dy = b.y + b.height / 2 - a.y - a.height / 2;
  const x = Math.abs(dx) - (a.width + b.width) / 2;
  const y = Math.abs(dy) - (a.height + b.height) / 2;
  const h = dx > 0 ? "right" : "left", v = dy > 0 ? "bottom" : "top";
  if (x <= 0 && y <= 0) return null;
  if (x <= 0) return [v, opposite[v]];
  if (y <= 0) return [h, opposite[h]];
  // Keep a deliberate, forward-facing connection when it has room to bend.
  if ((start === h && end === opposite[h] && x >= Math.abs(dy) * .65) ||
      (start === v && end === opposite[v] && y >= Math.abs(dx) * .65) ||
      (start === h && end === opposite[v]) ||
      (start === v && end === opposite[h])) return [start, end];
  // Penalize sharp bends at the ports, especially on wide or tall cards.
  const candidates = [
    [h, opposite[h], Math.hypot(x, dy) + Math.abs(dy) * .65],
    [v, opposite[v], Math.hypot(dx, y) + Math.abs(dx) * .65],
    [h, opposite[v], Math.hypot(x + b.width / 2, y + a.height / 2) * 1.15],
    [v, opposite[h], Math.hypot(x + a.width / 2, y + b.height / 2) * 1.15]
  ];
  return candidates.reduce((best, pair) => pair[2] < best[2] ? pair : best).slice(0, 2);
}

// Obsidian's minimum curve handle is 70px. In a narrower gap this can
// produce a loop even when both ends point the right way.
function shortenCurve(edge) {
  const curve = edge.bezier;
  if (!curve || !edge.path?.display) return;
  const { from, to, cp1, cp2 } = curve;
  const controls = () => `C${cp1.x},${cp1.y} ${cp2.x},${cp2.y}`;
  const old = controls();
  if (!curve.path?.includes(old)) return;
  let changed = false;
  for (const [anchor, cp] of [[from, cp1], [to, cp2]]) {
    const axis = cp.x === anchor.x ? "y" : "x";
    const limit = Math.abs(from[axis] - to[axis]) * .5;
    const offset = cp[axis] - anchor[axis];
    if (Math.abs(offset) > limit) {
      cp[axis] = anchor[axis] + Math.sign(offset) * limit;
      changed = true;
    }
  }
  if (!changed) return;
  const next = controls();
  curve.path = curve.path.replace(old, next);
  for (const path of [edge.path.display, edge.path.interaction])
    path.setAttribute("d", path.getAttribute("d").replace(old, next));
}

// Project ports only while Canvas measures or draws a connection. Its
// user-defined anchors remain intact for saving, undo and disabling routing.
function flexibleEdge(edge, options) {
  function ports() {
    const { from, to, canvas: c, unknownData: data } = edge;
    if (!options.flexibleArrows || from.node === to.node ||
        !c.nodes.has(from.node.id) || !c.nodes.has(to.node.id) ||
        data?.fromFloating || data?.toFloating || data?.styleAttributes?.pathfinding ||
        c.canvasEl.classList.contains("is-connecting")) return null;
    return arrowSides(from.node, to.node, from.side, to.side);
  }
  function project(draw) {
    return original => (...args) => {
      const { from, to } = edge;
      const sides = ports();
      if (!sides) return original(...args);
      const [start, end] = sides;
      edge.from = { ...from, side: start };
      edge.to = { ...to, side: end };
      try {
        const result = original(...args);
        if (draw) shortenCurve(edge);
        return result;
      } finally {
        edge.from = from;
        edge.to = to;
      }
    };
  }
  const restorePath = wrap(edge, "updatePath", project(true));
  const restoreBox = wrap(edge, "getBBox", project(false));
  // Canvas chooses which end to reconnect on the first drag movement, after
  // pointerdown returns. Expose both visible ports for that gesture only.
  let release;
  const restorePointer = wrap(edge, "onConnectionPointerdown", original => event => {
    release?.();
    const sides = ports();
    if (!sides || !event.isPrimary || event.button !== 0 || edge.canvas.readonly) return original(event);
    const { from, to } = edge;
    const start = from.side, end = to.side;
    const win = edge.canvas.wrapperEl.ownerDocument.defaultView;
    [from.side, to.side] = sides;
    const events = ["pointerup", "pointercancel", "blur"];
    release = () => {
      for (const type of events) win.removeEventListener(type, release, true);
      // The moved end is replaced by Canvas, so only restore the old objects.
      from.side = start;
      to.side = end;
      release = null;
    };
    for (const type of events) win.addEventListener(type, release, true);
    try { return original(event); }
    catch (error) { release?.(); throw error; }
  });
  return () => { release?.(); restorePointer(); restorePath(); restoreBox(); };
}

function installRouting(c, options) {
  const routes = new Map();
  function add(edge) {
    if (!routes.has(edge)) routes.set(edge, flexibleEdge(edge, options));
  }
  const restoreAdd = wrap(c, "addEdge", original => edge => {
    const result = original(edge);
    add(edge);
    return result;
  });
  const restoreRemove = wrap(c, "removeEdge", original => edge => {
    const result = original(edge);
    routes.get(edge)?.();
    routes.delete(edge);
    return result;
  });
  for (const edge of c.edges.values()) { add(edge); c.markMoved(edge); }
  return () => {
    restoreAdd();
    restoreRemove();
    for (const [edge, restore] of routes) {
      restore();
      if (c.edges.has(edge.id)) c.markMoved(edge);
    }
  };
}

function nearest(c, node, side) {
  const v = vertical(side);
  const x = node ? node.x + node.width / 2 : c.x;
  const y = node ? node.y + node.height / 2 : c.y;
  let best = null, score = Infinity;
  for (const other of c.nodes.values()) {
    if (other === node || other.getData().type === "group") continue;
    const dx = other.x + other.width / 2 - x, dy = other.y + other.height / 2 - y;
    const forward = sign(side) * (v ? dy : dx);
    const across = Math.abs(v ? dx : dy);
    if (node && forward <= 0) continue;
    const cost = node ? forward + across * 2 + across ** 2 / forward : Math.hypot(dx, dy);
    if (cost < score) { score = cost; best = other; }
  }
  return best;
}

// Work in the same two axes for horizontal and vertical trees.
function axes(side) {
  return vertical(side)
    ? { along: "y", across: "x", length: "height", breadth: "width" }
    : { along: "x", across: "y", length: "width", breadth: "height" };
}
function beyond(parent, size, side) {
  const { along, length } = axes(side);
  return sign(side) > 0 ? parent[along] + parent[length] + levelGap : parent[along] - size[length] - levelGap;
}
const defaultCard = { width: 160, height: 40 };
function visualSide(link, flexible) {
  if (!link) return null;
  if (!flexible) return link.side;
  const sides = arrowSides(link.parent, link.child, link.side, opposite[link.side]);
  return sides && sides[1] === opposite[sides[0]] ? sides[0] : link.side;
}
function clearAxis(nodes, fixedPos, size, axis, lenKey, fixedAxis, fixedLenKey, start, dir) {
  const obstacles = nodes.filter(n =>
    n[fixedAxis] < fixedPos + size[fixedLenKey] + gap &&
    fixedPos < n[fixedAxis] + n[fixedLenKey] + gap);
  let v = start;
  if (dir > 0) {
    for (const n of obstacles.sort((a, b) => a[axis] - b[axis])) {
      if (n[axis] >= v + size[lenKey] + gap) break;
      if (v < n[axis] + n[lenKey] + gap) v = Math.max(v, n[axis] + n[lenKey] + gap);
    }
  } else {
    for (const n of obstacles.sort((a, b) => (b[axis] + b[lenKey]) - (a[axis] + a[lenKey]))) {
      if (n[axis] + n[lenKey] + gap <= v) break;
      if (v + size[lenKey] + gap > n[axis]) v = Math.min(v, n[axis] - size[lenKey] - gap);
    }
  }
  return v;
}
function edgeGap(a, b) {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  return Math.hypot(dx, dy);
}
function place(c, g, node, kind, fallback, size = defaultCard, flexible = true) {
  const link = g.incoming.get(node);
  const parent = kind === "child" ? node : kind === "sibling" ? link?.parent : null;
  const root = g.rootOf(node);
  const automatic = root?.getData().canvasBranchesLayout;
  const direction = automatic || fallback;
  const children = g.out.get(node) || [];
  const sideOf = l => visualSide(l, flexible && !automatic);
  let side = (kind === "child" && sideOf(children[0])) || sideOf(link) || direction;
  if (direction === "both" && node === root && kind === "child" &&
      children.every(l => { const s = sideOf(l); return s === "left" || s === "right"; })) {
    const balance = children.reduce((sum, l) => sum + sign(sideOf(l)) * g.branch(l.child).size, 0);
    side = balance > 0 ? "left" : "right";
  }
  if (!opposite[side]) side = "right";
  const { along, across, breadth, length } = axes(side);
  const pos = { x: c.x - size.width / 2, y: c.y - size.height / 2 };
  if (parent) {
    pos[along] = beyond(parent, size, side);
    pos[across] = parent[across] + (parent[breadth] - size[breadth]) / 2;
  }
  if (kind === "sibling" && node) {
    pos[along] = node[along];
    pos[across] = node[across] + node[breadth] + gap;
  }
  if (parent && automatic) {
    if (kind === "child") {
      const siblings = (g.out.get(parent) || []).filter(l => l.side === side);
      for (const { child } of siblings) pos[across] = Math.max(pos[across], child[across] + child[breadth] + gap);
    } else if (kind === "sibling") {
      pos[across] = node[across] + 1;
    }
    return { parent, pos, size, side };
  }
  // Search both sides along the cross-axis, with an off-axis fallback if both
  // directions are congested. A group is a container, not an obstacle.
  const nodes = [...c.nodes.values()].filter(n => n.getData().type !== "group");
  const anchor = kind === "sibling" && node ? node : parent;
  const idealAlong = pos[along];
  const idealAcross = anchor ? anchor[across] + (anchor[breadth] - size[breadth]) / 2 : pos[across];
  const startPos = kind === "sibling" && node ? node[across] + node[breadth] + gap : pos[across];
  const startNeg = kind === "sibling" && node ? node[across] - size[breadth] - gap : pos[across];
  const candidates = [
    { [along]: idealAlong, [across]: clearAxis(nodes, idealAlong, size, across, breadth, along, length, startPos, 1), off: 0, bias: 0 },
    { [along]: idealAlong, [across]: clearAxis(nodes, idealAlong, size, across, breadth, along, length, startNeg, -1), off: 0, bias: 1 }
  ];
  const onParentSide = v => !parent || (sign(side) > 0
    ? v >= parent[along] + parent[length] + gap
    : v + size[length] <= parent[along] - gap);
  if (kind === "sibling" && node) {
    for (const dir of [sign(side), -sign(side)]) {
      const start = dir > 0 ? node[along] + node[length] + gap : node[along] - size[length] - gap;
      const v = clearAxis(nodes, idealAcross, size, along, length, across, breadth, start, dir);
      if (onParentSide(v)) candidates.push({ [along]: v, [across]: idealAcross, off: 1, bias: dir === sign(side) ? 2 : 3 });
    }
  } else if (kind === "child" && parent) {
    const v = clearAxis(nodes, idealAcross, size, along, length, across, breadth, idealAlong, sign(side));
    if (onParentSide(v)) candidates.push({ [along]: v, [across]: idealAcross, off: 1, bias: 2 });
  }
  const score = cand => (anchor
    ? edgeGap(anchor, { x: cand.x, y: cand.y, ...size })
    : Math.abs(cand[across] - idealAcross)) + (cand.off ? 240 : 0);
  const best = candidates.reduce((a, b) => {
    const sa = score(a), sb = score(b);
    return Math.abs(sa - sb) < 0.5 ? (a.bias <= b.bias ? a : b) : (sa < sb ? a : b);
  });
  pos.x = best.x;
  pos.y = best.y;
  return { parent, pos, size, side };
}

// Lay out a spanning tree, leaving cross-links and the root's position intact.
function arrange(g, root, direction) {
  const { along, across, breadth } = axes(direction);
  const tree = new Map([[root, []]]), span = new Map(), sides = new Map();
  for (const [node, links] of tree) {
    const children = [...(g.out.get(node) || [])].sort((a,b) => a.child[across] - b.child[across]);
    for (const link of children) {
      if (tree.has(link.child)) continue;
      tree.set(link.child, []);
      const side = direction === "both"
        ? sides.get(node) || (link.side === "left" ? "left" : "right")
        : direction;
      sides.set(link.child, side);
      links.push(link);
    }
  }
  const total = links => links.reduce((sum, l) => sum + span.get(l.child) + gap, -gap);
  for (const [node, links] of [...tree].reverse())
    span.set(node, Math.max(node[breadth], total(links)));
  for (const [node, links] of tree) {
    for (const side of new Set(links.map(l => sides.get(l.child)))) {
      const row = links.filter(l => sides.get(l.child) === side);
      let cursor = node[across] + (node[breadth] - total(row)) / 2;
      for (const { child, edge } of row) {
        const a = beyond(node, child, side);
        const b = Math.round(cursor + (span.get(child) - child[breadth]) / 2);
        if (child[along] !== a || child[across] !== b)
          child.moveTo({ [along]: a, [across]: b });
        cursor += span.get(child) + gap;
        const fromSide = edge.from.node === node ? side : opposite[side];
        if (edge.from.side !== fromSide || edge.to.side !== opposite[fromSide])
          edge.setData({ ...edge.getData(), fromSide, toSide: opposite[fromSide] });
      }
    }
  }
}

// Pick a side for every main branch, then lay the tree out again. Branches keep
// their reading order: down the right side first, then down the left.
function toggleSides(g, root, oneSide) {
  const seen = new Set([root]), links = [];
  for (const l of g.out.get(root) || []) if (!seen.has(l.child)) { seen.add(l.child); links.push(l); }
  if (!links.length) return null;
  const isLeft = l => l.side === "left";
  const both = !(links.some(isLeft) && links.some(l => !isLeft(l)));
  links.sort((a, b) => isLeft(a) - isLeft(b) || a.child.y - b.child.y || a.child.x - b.child.x);
  const direction = both ? "both" : oneSide;
  let split = links.length;
  if (both) {
    const span = node => {
      let total = -gap;
      for (const { child } of g.out.get(node) || []) {
        if (seen.has(child)) continue;
        seen.add(child);
        total += span(child) + gap;
      }
      return Math.max(node.height, total);
    };
    const spans = links.map(l => span(l.child) + gap);
    const all = spans.reduce((a, b) => a + b, 0);
    let right = 0, best = Infinity;
    spans.forEach((height, i) => {
      right += height;
      const uneven = Math.abs(all - 2 * right);
      if (uneven < best) { best = uneven; split = i + 1; }
    });
  }
  links.forEach(({ child, edge }, i) => {
    const side = both ? (i < split ? "right" : "left") : oneSide;
    const fromSide = edge.from.node === root ? side : opposite[side];
    edge.setData({ ...edge.getData(), fromSide, toSide: opposite[fromSide] });
    // arrange sorts by position, so these only need to be in the right order.
    child.moveTo({ x: i, y: i });
  });
  setLayout(root, direction);
  return direction;
}

function setLayout(root, direction) {
  const data = root.getData();
  if (direction) data.canvasBranchesLayout = direction;
  else delete data.canvasBranchesLayout;
  root.setData(data);
}

function freeAfterMove(c, node) {
  const root = graph(c).rootOf(node);
  if (node !== root && root.getData().canvasBranchesLayout) {
    setLayout(root, null);
    new Notice("Tree switched to free-form. Press A to restore auto layout.");
  }
}

function shift(nodes, dx, dy) {
  for (const n of nodes) n.moveTo({ x: n.x + dx, y: n.y + dy });
}
function resize(c, node, width, height) {
  if (width === node.width && height === node.height) return false;
  const g = graph(c);
  const side = g.incoming.get(node)?.side;
  const x = side === "left" ? node.x + node.width - width : node.x;
  const y = side === "top" ? node.y + node.height - height : node.y;
  const before = node.rect;
  node.moveAndResize({ x, y, width, height });
  const root = g.rootOf(node);
  const direction = root.getData().canvasBranchesLayout;
  if (direction) {
    arrange(g, root, direction);
    return true;
  }
  // Move only branches in the path of a growing card, including a sibling below it.
  const parent = g.incoming.get(node)?.parent;
  const links = [...(g.out.get(node) || [])];
  if (parent) for (const sibling of g.out.get(parent)) {
    if (sibling.child !== node && sibling.side === side)
      links.push({ child: sibling.child, side: vertical(side) ? "right" : "bottom" });
  }
  const moved = new Set([node]);
  for (const { child, side: dir } of links) {
    if (moved.has(child)) continue;
    const { along, length, across, breadth } = axes(dir);
    const step = sign(dir);
    const end = n => step > 0 ? n[along] + n[length] : -n[along];
    const start = step > 0 ? child[along] : -child[along] - child[length];
    if (end(node) <= end(before) || start < end(before) - 1 ||
        node[across] >= child[across] + child[breadth] || child[across] >= node[across] + node[breadth]) continue;
    const delta = end(node) + gap - start;
    if (delta <= 0) continue;
    const branch = g.branch(child);
    if (branch.has(node)) continue;
    for (const n of moved) branch.delete(n);
    shift(branch, vertical(dir) ? 0 : step * delta, vertical(dir) ? step * delta : 0);
    for (const n of branch) moved.add(n);
  }
  return true;
}

const minCard = 28, pad = 12, scrollThreshold = 360, maxAutoHeight = 480, maxAspect = 1.5;
function syncScroll(node) {
  const el = node.child?.previewMode?.renderer?.previewEl;
  if (!el?.isConnected) return;
  const scrollable = el.scrollHeight > scrollThreshold && el.scrollHeight > el.clientHeight + 8;
  node.nodeEl.classList.toggle("cb-scrollable", scrollable);
  if (!scrollable && el.scrollTop) el.scrollTop = 0;
}
function syncEditorScroll(view) {
  const scroller = view?.scrollDOM;
  if (!scroller) return;
  const scrollable = view.contentHeight > scrollThreshold && view.contentHeight > scroller.clientHeight + 8;
  scroller.classList.toggle("cb-scrollable", scrollable);
  if (!scrollable && scroller.scrollTop) scroller.scrollTop = 0;
}
function cardBorders(node, compact) {
  const box = node.nodeEl.querySelector?.(".canvas-node-container");
  const cs = box ? node.nodeEl.ownerDocument.defaultView.getComputedStyle(box) : null;
  const x = cs ? (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0) : (compact ? 4 : 2);
  const y = Math.max(compact ? 4 : 2, cs ? (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0) : 0);
  return { x, y };
}
function measureHeightAt(node, width) {
  const el = node.child?.previewMode?.renderer?.previewEl;
  if (!el?.isConnected || !el.clientWidth) return null;
  if (!node.text.trim()) return defaultCard.height;
  node.nodeEl.classList.add("cb-text");
  const compact = node.nodeEl.matches("[data-cb-depth], .cb-comment");
  const border = cardBorders(node, compact);
  const oldWidth = el.style.width;
  let height;
  try {
    el.style.width = Math.max(1, width - border.x) + "px";
    el.classList.add("cb-measuring");
    height = el.scrollHeight + pad + border.y;
  } finally {
    el.classList.remove("cb-measuring");
    el.style.width = oldWidth;
  }
  return Math.max(minCard, Math.ceil((height - 0.5) / 4) * 4);
}
function maxHeightForWidth(width) {
  return Math.min(maxAutoHeight, Math.max(defaultCard.height, Math.round(width * maxAspect)));
}
// Keep text visible as a card is narrowed, slim it back down as it widens, and
// stop narrowing before the card turns into an awkwardly tall column.
function reflowWidthAndHeight(desiredWidth, measureHeight, state) {
  const w = Math.max(minCard, Math.round(desiredWidth));
  const h = measureHeight(w);
  if (h == null) return null;
  const limit = maxHeightForWidth(w);
  if (h <= limit) {
    state.lastValidWidth = w;
    return { width: w, height: h };
  }
  const upper = Math.max(state.lastValidWidth || 0, state.startWidth);
  if (w < upper) {
    if (state.cutoff == null) {
      const upperH = measureHeight(upper);
      if (upperH != null && upperH <= maxHeightForWidth(upper)) {
        let lo = minCard, hi = upper;
        while (hi - lo > 4) {
          const mid = Math.round(((lo + hi) / 2) / 4) * 4;
          if (mid === lo || mid === hi) break;
          const mh = measureHeight(mid);
          if (mh != null && mh <= maxHeightForWidth(mid)) hi = mid;
          else lo = mid;
        }
        state.cutoff = { width: hi, height: measureHeight(hi) ?? upperH };
      } else {
        state.cutoff = false;
      }
    }
    if (state.cutoff) return state.cutoff;
  }
  return { width: w, height: Math.min(h, limit) };
}
function reflowableNode(node, options) {
  let release;
  const restorePointer = wrap(node, "onResizePointerdown", original => (event, side) => {
    release?.();
    if (!options.autoFit || !isText(node) || node.canvas.readonly ||
        !event.isPrimary || event.button !== 0 || !(side?.includes("left") || side?.includes("right")))
      return original(event, side);
    const start = { x: node.x, y: node.y, width: node.width, height: node.height };
    const midY = start.y + start.height / 2;
    const leftEdge = start.x, rightEdge = start.x + start.width;
    const anchorRight = side.includes("left");
    const anchorTop = side.includes("bottom") && !side.includes("top");
    const anchorBottom = side.includes("top") && !side.includes("bottom");
    const state = { startWidth: start.width, lastValidWidth: null, cutoff: null };
    const restoreMove = wrap(node, "moveAndResize", origMove => rect => {
      const size = reflowWidthAndHeight(rect.width, w => measureHeightAt(node, w), state);
      if (!size) return origMove(rect);
      const x = anchorRight ? rightEdge - size.width : leftEdge;
      const y = anchorTop ? start.y
        : anchorBottom ? start.y + start.height - size.height
        : Math.round(midY - size.height / 2);
      const result = origMove({ x, y, width: size.width, height: size.height });
      syncScroll(node);
      return result;
    });
    const win = node.canvas.wrapperEl.ownerDocument.defaultView;
    const onKey = e => { if (e.key === "Escape") release?.(); };
    const events = ["pointerup", "pointercancel", "blur"];
    release = () => {
      for (const type of events) win.removeEventListener(type, release, true);
      win.removeEventListener("keydown", onKey, true);
      restoreMove();
      release = null;
    };
    for (const type of events) win.addEventListener(type, release, true);
    win.addEventListener("keydown", onKey, true);
    try { return original(event, side); }
    catch (error) { release?.(); throw error; }
  });
  return () => { release?.(); restorePointer(); };
}
function installResizeReflow(c, options) {
  const nodes = new Map();
  function add(node) {
    if (!nodes.has(node) && typeof node.onResizePointerdown === "function")
      nodes.set(node, reflowableNode(node, options));
  }
  const restoreAdd = wrap(c, "addNode", original => node => {
    const result = original(node);
    add(node);
    return result;
  });
  const restoreRemove = wrap(c, "removeNode", original => node => {
    const result = original(node);
    nodes.get(node)?.();
    nodes.delete(node);
    return result;
  });
  for (const node of c.nodes.values()) add(node);
  return () => {
    restoreAdd();
    restoreRemove();
    for (const restore of nodes.values()) restore();
  };
}
function measureCard(node, shrinkOnly = false) {
  const c = node.canvas;
  const cm = node.child?.editMode?.cm;
  const el = cm?.contentDOM || node.child?.previewMode?.renderer?.previewEl;
  if (!el?.isConnected || !el.clientWidth || c.readonly || c.nodes.get(node.id) !== node) return null;
  node.nodeEl.classList.add("cb-text");
  const context = el.ownerDocument.createElement("canvas").getContext("2d");
  context.font = el.ownerDocument.defaultView.getComputedStyle(el).font;
  const text = cm ? cm.state.doc.toString() : node.text;
  let longest = 0;
  for (const line of text.split("\n")) {
    longest = Math.max(longest, context.measureText(line.slice(0, 256)).width);
    if (longest >= 440) break;
  }
  const compact = node.nodeEl.matches("[data-cb-depth], .cb-comment");
  const unit = compact ? 4 : 20;
  const round = n => Math.ceil(n / unit) * unit;
  const width = Math.min(shrinkOnly ? node.width : 480,
    Math.max(compact ? 100 : 180, round(longest + (compact ? 36 : 56))));
  // Text plus even top/bottom padding and border: one line of 16px body text is 40px.
  let height;
  if (!text.trim()) {
    height = defaultCard.height;
  } else if (cm) {
    height = Math.max(minCard, Math.ceil((cm.contentHeight + pad + cardBorders(node, compact).y - 0.5) / 4) * 4);
  } else {
    height = measureHeightAt(node, width);
    if (height == null) return null;
  }
  if (shrinkOnly && height > node.height) return null;
  return { width, height };
}

function fit(node) {
  const size = measureCard(node);
  const changed = size && resize(node.canvas, node, size.width, size.height);
  syncScroll(node);
  return changed;
}

function commentPreset(data, size) {
  const result = { ...data };
  if (data.canvasBranchesComment) {
    const saved = data.canvasBranchesOriginalSize;
    if (saved && Number.isFinite(saved.width) && saved.width > 0 &&
        Number.isFinite(saved.height) && saved.height > 0) {
      result.width = saved.width;
      result.height = saved.height;
    }
    delete result.canvasBranchesOriginalSize;
    delete result.canvasBranchesComment;
  } else {
    result.canvasBranchesComment = true;
    result.canvasBranchesOriginalSize = { width: data.width, height: data.height };
    if (size) {
      result.width = size.width;
      result.height = size.height;
    }
  }
  return result;
}

// Remove an empty leaf text card once editing ends, restoring selection if it was active.
function pruneEmpty(c, node, draft) {
  if (c.readonly || node.destroyed || !isText(node) || c.nodes.get(node.id) !== node) return null;
  if (node.text.trim()) return null;
  const g = graph(c);
  if (g.out.get(node)?.length) return null;
  const wasSelected = !!c.selection?.has(node);
  const parent = g.incoming.get(node)?.parent;
  if (!draft) c.requestPushHistory?.run?.();
  for (const edge of [...(c.getEdgesForNode?.(node) || [])]) c.removeEdge?.(edge);
  c.removeNode(node);
  if (draft?.firstBranch && draft.parent && c.nodes.get(draft.parent.id) === draft.parent &&
      !(c.getEdgesForNode?.(draft.parent)?.length)) {
    setLayout(draft.parent, null);
  }
  if (parent && c.nodes.get(parent.id) === parent) {
    const next = graph(c);
    const root = next.rootOf(parent);
    const direction = root?.getData().canvasBranchesLayout;
    if (direction) arrange(next, root, direction);
  }
  const back = [draft?.returnTo, parent].find(n => n && n !== node && c.nodes.get(n.id) === n) || null;
  if (wasSelected && back) c.selectOnly?.(back);
  c.requestSave?.();
  return { removed: true, wasSelected, back };
}

// Open the editor with the cursor after the last character.
function editAtEnd(node, tries = 10) {
  if (node.destroyed) return;
  if (tries === 10 && !node.child?.editMode) node.startEditing();
  const cm = node.child?.editMode?.cm;
  if (!cm) { if (tries) window.setTimeout(() => editAtEnd(node, tries - 1), 20); return; }
  cm.dispatch({ selection: { anchor: cm.state.doc.length } });
  cm.focus();
}

// Text cards use CodeMirror in an iframe. Listen inside that editor only.
function createEditorPlugin(plugin) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      const node = view.state.field(editorInfoField, false)?.node;
      if (!isText(node)) return;
      this.node = node;
      this.view = view;
      view.scrollDOM?.classList.add("cb-editor");
      syncEditorScroll(view);
    }
    update(update) {
      if (!this.node) return;
      if (update.docChanged || update.geometryChanged || update.viewportChanged)
        syncEditorScroll(update.view);
      if (!update.docChanged) return;
      this.changed = true;
      if (plugin.options.autoFit) plugin.schedule(this.node);
    }
    destroy() {
      if (!this.node) return;
      this.view.scrollDOM?.classList.remove("cb-editor", "cb-scrollable");
      const node = this.node;
      const text = this.view.state.doc.toString();
      if (this.changed && text.trim() && plugin._loaded && plugin.options.autoFit) plugin.schedule(node);
      // Escape closes the iframe but can leave Canvas in its editing state.
      // Remove empty leaf cards on exit, and clear any scroll offset on kept cards.
      queueMicrotask(() => {
        if (!plugin._loaded || node.destroyed || node.child?.editMode) return;
        const draft = plugin.drafts.get(node);
        plugin.drafts.delete(node);
        const c = node.canvas;
        if (plugin.patches.has(c) && !text.trim() && !(node.text || "").trim()) {
          window.clearTimeout(plugin.pending.get(node));
          plugin.pending.delete(node);
          const pruned = pruneEmpty(c, node, draft);
          if (pruned) {
            const doc = c.wrapperEl.ownerDocument;
            if (pruned.wasSelected && doc.activeElement === doc.body && plugin.canvas() === c)
              c.wrapperEl.focus({ preventScroll: true });
            return;
          }
        }
        node.setIsEditing(false);
        syncScroll(node);
        node.child?.previewMode?.renderer?.onRendered?.(() => {
          if (plugin._loaded && !node.destroyed && !node.child?.editMode) syncScroll(node);
        });
        const { wrapperEl, selection } = c;
        const doc = wrapperEl.ownerDocument;
        if (selection.has(node) && doc.activeElement === doc.body && plugin.canvas() === c)
          wrapperEl.focus({ preventScroll: true });
      });
    }
  });
}

function createDragHandler(plugin, c, original) {
  return function drag(event, element, node) {
    const root = node || single(c);
    if (!root || c.readonly || c.selection.size > 1 || event.altKey || root.getData().type === "group")
      return original.apply(this, arguments);
    const together = (plugin.options.dragBranch || event.shiftKey) && !event.metaKey && !event.ctrlKey;
    const branch = together ? graph(c).branch(root) : new Set([root]);
    const { x, y } = root;
    if (branch.size > 1) c.selectAll(branch);
    let handlers;
    try { handlers = original.apply(this, arguments); }
    finally { if (branch.size > 1) c.selectOnly(root); }
    if (handlers?.end) {
      const end = handlers.end;
      handlers.end = e => {
        if (root.x !== x || root.y !== y) freeAfterMove(c, root);
        return end(e);
      };
    }
    return handlers;
  };
}

class CanvasBranches extends Plugin {
  async onload() {
    this.options = { ...defaults, ...await this.loadData() };
    this.pending = new Map();
    this.patches = new Map();
    this.guides = new Map();
    this.drafts = new WeakMap();
    this.register(() => {
      this._cancelSpaceTap?.();
      for (const timer of this.pending.values()) window.clearTimeout(timer);
      this.pending.clear();
      for (const restore of this.patches.values()) restore();
      this.patches.clear();
    });
    this.addSettingTab(new BranchSettings(this.app, this));
    this.commands();
    const workspace = this.app.workspace;
    this.registerEvent(workspace.on("layout-change", () => this.track()));
    this.registerEvent(workspace.on("active-leaf-change", () => this.track()));
    this.registerEvent(workspace.on("file-open", () => this.track()));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      const i = this.options.maps.indexOf(oldPath);
      if (i < 0) return;
      this.options.maps[i] = file.path;
      void this.saveData(this.options);
      this.track();
    }));
    this.registerEvent(this.app.vault.on("delete", file => {
      if (!this.options.maps.includes(file.path)) return;
      this.options.maps = this.options.maps.filter(path => path !== file.path);
      void this.saveData(this.options);
    }));
    workspace.onLayoutReady(() => this.track());
    this.registerEditorExtension(createEditorPlugin(this));
  }
  canvas() {
    const view = this.app.workspace.getActiveViewOfType(ItemView);
    return view?.getViewType() === "canvas" ? view.canvas : null;
  }
  isMap(c) {
    return this.options.maps.includes(c.view.file?.path);
  }
  commentButton(c) {
    const menu = c.menu?.menuEl;
    if (!menu) return;
    const node = single(c);
    let button = menu.querySelector(".cb-comment-toggle");
    if (!isText(node) || c.readonly) {
      button?.remove();
      return;
    }
    if (!button) {
      button = menu.createEl("button", {
        cls: "clickable-icon cb-comment-toggle",
        attr: { type: "button", "data-tooltip-position": "top" }
      });
      setIcon(button, "message-square");
      menu.querySelector(".lucide-edit")?.closest("button")?.after(button);
      button.addEventListener("pointerdown", e => {
        e.preventDefault();
        e.stopPropagation();
      });
      button.addEventListener("click", e => {
        e.stopPropagation();
        const selected = single(c);
        if (c.readonly || c.isDragging || !isText(selected)) return;
        if (selected.child?.editMode) selected.child.showPreview(true);
        this.run("comment", c, selected);
        c.wrapperEl.focus({ preventScroll: true });
      });
    }
    const on = !!node.getData().canvasBranchesComment;
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", (on ? "Remove comment style" : "Comment style") +
      (this.options.keys ? " (C)" : ""));
  }
  toggleMap(c) {
    const path = c.view.file?.path;
    if (!path) return;
    const on = !this.isMap(c);
    this.options.maps = on ? [...this.options.maps, path] : this.options.maps.filter(p => p !== path);
    void this.saveData(this.options);
    for (const canvas of this.patches.keys()) {
      if (canvas.view.file?.path === path) decorate(canvas, on);
    }
    new Notice(on ? "Mind map on · Paste a screenshot on a selected topic to connect it." : "Mind map off");
  }
  track() {
    const live = new Set(this.app.workspace.getLeavesOfType("canvas").map(l => l.view.canvas).filter(Boolean));
    for (const [c, restore] of this.patches) {
      if (!live.has(c)) { restore(); this.patches.delete(c); }
    }
    for (const c of live) {
      if (this.patches.has(c)) {
        if (c.wrapperEl.classList.contains("cb-map") !== this.isMap(c)) decorate(c, this.isMap(c));
        continue;
      }
      if (typeof c.handleSelectionDrag !== "function") continue;
      // Outside the zoomable surface and its screenshot area. The pane's flex
      // layout reserves space above the canvas, including in split views.
      const guide = c.view.containerEl.createDiv({
        cls: "cb-guide", attr: { role: "region", "aria-label": "Canvas shortcuts" }
      });
      c.view.contentEl.before(guide);
      this.guides.set(c, guide);
      renderGuide(guide, this.options, () => this.toggleMap(c));
      const restoreRouting = installRouting(c, this.options);
      const restoreReflow = installResizeReflow(c, this.options);
      // Canvas caches its screen coordinates for hit testing. The pane size
      // stays the same when the guide wraps or hides, so refresh that cache.
      const observer = new ResizeObserver(() => {
        if (c.wrapperEl.clientWidth && c.wrapperEl.clientHeight) c.onResize();
      });
      observer.observe(c.wrapperEl);
      // Saving also covers manual edge changes. Import covers loading and undo.
      let pending = false;
      const refresh = original => (...args) => {
        const result = original(...args);
        if (!pending) {
          pending = true;
          queueMicrotask(() => {
            pending = false;
            if (this.patches.has(c)) {
              decorate(c, this.isMap(c));
              this.commentButton(c);
            }
          });
        }
        return result;
      };
      const restoreSave = wrap(c, "requestSave", refresh);
      const restoreImport = wrap(c, "importData", refresh);
      const restoreMenu = c.menu && wrap(c.menu, "render", original => (...args) => {
        const result = original(...args);
        this.commentButton(c);
        return result;
      });
      this.commentButton(c);
      const restorePaste = wrap(c, "importFileNodes", original => (files, pos) => {
        const parent = single(c);
        if (!this.isMap(c) || !isText(parent) || c.readonly || parent.child?.editMode ||
            files.length !== 1 || !/^(png|jpg|jpeg|gif|webp|bmp|avif)$/i.test(files[0].extension))
          return original(files, pos);
        return this.pasteImage(c, parent, files);
      });
      decorate(c, this.isMap(c));
      const original = c.handleSelectionDrag;
      const own = Object.hasOwn(c, "handleSelectionDrag");
      const drag = createDragHandler(this, c, original);
      // Canvas registers arrows in its own scope before DOM listeners run.
      // Let the native bindings handle everything we leave untouched.
      const scope = c.view.scope;
      const key = scope.register(null, null, event => this.keydown(event, c));
      scope.keys.splice(scope.keys.indexOf(key), 1);
      scope.keys.unshift(key);
      c.handleSelectionDrag = drag;
      // Obsidian stops manual resizing at 50px and defaults new cards to 250x60.
      const minDimension = c.config.minContainerDimension;
      const defaultSize = c.config.defaultTextNodeDimensions;
      c.config.minContainerDimension = minCard;
      c.config.defaultTextNodeDimensions = { ...defaultCard };
      this.patches.set(c, () => {
        c.config.minContainerDimension = minDimension;
        c.config.defaultTextNodeDimensions = defaultSize;
        restoreReflow();
        restoreRouting();
        restoreMenu?.();
        c.menu?.menuEl?.querySelector(".cb-comment-toggle")?.remove();
        restoreSave();
        restoreImport();
        restorePaste();
        decorate(c, false);
        for (const n of c.nodes.values()) n.nodeEl.classList.remove("cb-text", "cb-comment", "cb-scrollable");
        observer.disconnect();
        guide.remove();
        this.guides.delete(c);
        if (c.wrapperEl.isConnected && c.wrapperEl.clientWidth) c.onResize();
        scope.unregister(key);
        if (c.handleSelectionDrag !== drag) return;
        if (own) c.handleSelectionDrag = original;
        else delete c.handleSelectionDrag;
      });
    }
  }
  schedule(node, pass = 0) {
    window.clearTimeout(this.pending.get(node));
    this.pending.set(node, window.setTimeout(() => {
      this.pending.delete(node);
      const c = node.canvas;
      if (c.readonly || node.destroyed) return;
      if (c.isDragging) { this.schedule(node, pass); return; }
      const width = node.width;
      if (fit(node)) c.requestSave();
      // Text can wrap differently once Canvas has rendered the new width.
      if (width !== node.width && pass === 0) this.schedule(node, 1);
    }, pass ? 80 : 110));
  }
  async pasteImage(c, parent, files) {
    const source = c.view.file;
    let file;
    try {
      [file] = await this.app.importAttachments(files, null);
      if (!file) return;
      const image = new Image();
      image.src = this.app.vault.getResourcePath(file);
      await image.decode().catch(() => {});
      if (!this.patches.has(c) || c.view.file !== source || c.readonly ||
          c.nodes.get(parent.id) !== parent || !this.isMap(c)) {
        new Notice("Image saved in the vault. The original topic is no longer available.");
        return;
      }
      const w = image.naturalWidth || 320, h = image.naturalHeight || 200;
      const scale = Math.min(1, 320 / w, 240 / h);
      const size = { width: Math.max(80, Math.round(w * scale)), height: Math.max(60, Math.round(h * scale)) };
      this.create(c, parent, "child", { file, size });
    } catch (error) {
      console.error("Canvas Branches image paste", error);
      new Notice(file ? "Image saved, but could not be connected. " + file.path : "Could not import the image.");
    }
  }
  create(c, node, kind, { file, size: dimensions, comment } = {}) {
    if (c.readonly) return;
    if (!file && node?.child?.editMode) node.child.showPreview(true);
    const firstBranch = kind === "child" && this.options.autoLayout && !c.getEdgesForNode(node).length;
    const { parent, pos, size, side } = place(c, graph(c), node, kind, this.options.direction, dimensions, this.options.flexibleArrows);
    c.requestPushHistory?.run?.();
    const args = { pos, size, focus: false, save: false };
    const child = file ? c.createFileNode({ ...args, file }) : c.createTextNode(args);
    if (comment) child.setData({ ...child.getData(), canvasBranchesComment: true });
    if (parent) {
      if (firstBranch && !parent.getData().canvasBranchesLayout) setLayout(parent, this.options.direction);
      const edge = { id: crypto.randomUUID().replaceAll("-", "").slice(0, 16),
        fromNode: parent.id, fromSide: side, toNode: child.id, toSide: opposite[side] };
      c.importData({ nodes: [], edges: [edge] }, false, true);
      const g = graph(c);
      const root = g.rootOf(parent);
      if (root.getData().canvasBranchesLayout) arrange(g, root, root.getData().canvasBranchesLayout);
    } else if (this.options.autoLayout) {
      setLayout(child, this.options.direction);
    }
    c.requestSave();
    if (file) {
      if (single(c) === node && !node.child?.editMode) c.panIntoView(child.getBBox());
      return;
    }
    c.panIntoView(child.getBBox());
    this.drafts.set(child, { returnTo: node, parent, firstBranch });
    child.attach();
    child.render();
    child.startEditing();
  }
  run(id, c, node) {
    if (id === "map") return this.toggleMap(c);
    if (id === "add-comment") return this.create(c, node, "child", { comment: true });
    if (id === "comment") {
      // Apply the style and size together so one Undo restores both. Never
      // reflow the branch or alter the card's Markdown for a preset change.
      window.clearTimeout(this.pending.get(node));
      this.pending.delete(node);
      const data = node.getData();
      c.requestPushHistory?.run?.();
      node.nodeEl.classList.toggle("cb-comment", !data.canvasBranchesComment);
      const size = data.canvasBranchesComment ? null : measureCard(node, true);
      node.setData(commentPreset(data, size));
      c.requestSave();
      c.requestPushHistory?.run?.();
      return;
    }
    if (id === "new" || id === "child" || id === "sibling") return this.create(c, node, id);
    if (id === "edit") { editAtEnd(node); return; }
    if (id === "fit") { this.schedule(node); return; }
    if (id === "select") { c.selectAll(graph(c).branch(node)); return; }
    if (id === "auto") {
      const g = graph(c), root = g.rootOf(node);
      const next = root.getData().canvasBranchesLayout ? null : this.options.direction;
      c.requestPushHistory?.run?.();
      setLayout(root, next);
      if (next) arrange(g, root, next);
      c.requestSave();
      c.panIntoView(node.getBBox());
      new Notice(next ? "Auto layout on" : "Free-form layout");
      return;
    }
    if (id === "sides") {
      const g = graph(c);
      // With nothing selected, use the largest tree on the canvas.
      const root = node ? g.rootOf(node) : [...c.nodes.values()].filter(n => !g.incoming.has(n))
        .sort((a, b) => g.branch(b).size - g.branch(a).size)[0];
      if (!root || !g.out.get(root)?.length) return;
      c.requestPushHistory?.run?.();
      const { direction: preferred } = this.options;
      const next = toggleSides(g, root, preferred === "both" ? "right" : preferred);
      // Read the edges again: the sides have changed.
      if (next) arrange(graph(c), root, next);
      c.requestSave();
      c.panIntoView((node || root).getBBox());
      new Notice(next === "both" ? "Branches on both sides" : "Branches on one side");
      return;
    }
    if (id === "tidy") {
      const g = graph(c);
      c.requestPushHistory?.run?.();
      // Shrink or grow each rendered text card to its content first.
      for (const n of g.branch(node)) {
        const size = isText(n) && !n.getData().canvasBranchesComment && measureCard(n);
        if (size && (size.width !== n.width || size.height !== n.height)) n.moveAndResize({ x: n.x, y: n.y, ...size });
      }
      arrange(g, node, g.incoming.get(node)?.side || node.getData().canvasBranchesLayout || this.options.direction);
      c.requestSave();
      return;
    }
    const [action, side] = id.split("-");
    if (action === "go") {
      const next = nearest(c, node, side);
      if (next) { c.selectOnly(next); c.panIntoView(next.getBBox()); }
    } else if (action === "move") {
      const delta = sign(side) * (c.gridSpacing || 20);
      freeAfterMove(c, node);
      shift(graph(c).branch(node), vertical(side) ? 0 : delta, vertical(side) ? delta : 0);
      c.requestSave();
      c.panIntoView(node.getBBox());
    }
  }
  commands() {
    const commands = {
      map: "Toggle mind map for this canvas", comment: "Toggle comment style", "add-comment": "Attach a comment",
      new: "Add a standalone card", child: "Add child", sibling: "Add sibling",
      edit: "Edit text card", fit: "Fit text card", select: "Select branch", tidy: "Arrange branch", auto: "Toggle auto layout for this tree", sides: "Toggle one side or both sides"
    };
    for (const [side, name] of Object.entries({left:"left",right:"right",top:"up",bottom:"down"})) {
      commands["go-" + side] = "Go " + name;
      commands["move-" + side] = "Move branch " + name;
    }
    for (const [id, name] of Object.entries(commands)) this.addCommand({
      id, name, checkCallback: checking => {
        const c = this.canvas();
        if (!c || c.isDragging) return false;
        const node = single(c);
        if (!this.allowed(id, c, node)) return false;
        if (!checking) this.run(id, c, node);
        return true;
      }
    });
  }
  allowed(id, c, node) {
    if (id === "map") return !!c.view.file;
    if (id === "comment") return !c.readonly && isText(node) && !node.child?.editMode;
    if (id.startsWith("go-")) return !!node || !c.selection.size;
    if (id === "select") return !!node;
    if (c.readonly) return false;
    if (id === "new" || id === "sides") return true;
    if (!node) return false;
    if (id === "edit" || id === "fit") return isText(node);
    return node.getData().type !== "group";
  }
  spaceTap(c, node) {
    this._cancelSpaceTap?.();
    const win = c.wrapperEl.ownerDocument.defaultView, start = Date.now();
    const done = () => {
      win.removeEventListener("keyup", up, true);
      win.removeEventListener("pointerdown", done, true);
      win.removeEventListener("blur", done);
      if (this._cancelSpaceTap === done) this._cancelSpaceTap = null;
    };
    const up = e => {
      if (e.key !== " ") return;
      done();
      if (this._loaded && Date.now() - start < 400 && single(c) === node && !node.child?.editMode && !c.isDragging) editAtEnd(node);
    };
    this._cancelSpaceTap = done;
    win.addEventListener("keyup", up, true);
    win.addEventListener("pointerdown", done, true);
    win.addEventListener("blur", done);
  }
  keydown(e, c) {
    if (!this.options.keys || e.defaultPrevented || e.isComposing || e.altKey ||
        c !== this.canvas() || c.isDragging) return;
    const doc = c.wrapperEl.ownerDocument;
    const node = single(c);
    const editor = node?.child?.editMode?.cm;
    const editing = isText(node) && editor?.dom.contains(e.target);
    // Native arrows nudge even when Tab moved focus to a read-only toolbar button.
    if (c.readonly && arrows[e.key] && !editor && !e.target?.closest?.("input, textarea, [contenteditable]") &&
        (e.shiftKey || c.selection.size > 1 || e.target?.closest?.("button"))) return false;
    if (!editing && e.target !== doc.body && e.target !== c.wrapperEl && e.target !== c.canvasEl) return;
    if (doc.querySelector(".modal-container, .menu, .suggestion-container")) return;
    if (editor && !editing) return;
    const mod = Platform.isMacOS ? e.metaKey : e.ctrlKey;
    if (mod && e.key === "Enter" && this.allowed("child", c, node)) {
      if (!e.repeat) this.create(c, node, e.shiftKey ? "sibling" : "child");
      return false;
    }
    if (editing) return;
    if (mod && e.key.toLowerCase() === "e" && !e.shiftKey && isText(node) && !c.readonly) {
      editAtEnd(node);
      return false;
    }
    if (e.ctrlKey || e.metaKey) return;
    // A quick tap edits; holding Space and dragging still pans the canvas.
    if (e.key === " " && !e.shiftKey && !e.repeat && this.allowed("edit", c, node)) {
      this.spaceTap(c, node);
      return;
    }
    let id;
    if (arrows[e.key]) id = (e.shiftKey ? "move-" : "go-") + arrows[e.key];
    else if (!e.shiftKey && e.key.toLowerCase() === "m") id = "map";
    else if (e.key.toLowerCase() === "c") id = e.shiftKey ? "add-comment" : "comment";
    else if (!e.shiftKey && e.key === "Tab" && node) id = "child";
    else if (!e.shiftKey && e.key === "Enter") id = node ? "sibling" : !c.selection.size && "new";
    else if (!e.shiftKey && e.key === "F2") id = "edit";
    else if (!e.shiftKey && e.key.toLowerCase() === "a") id = "auto";
    else if (!e.shiftKey && e.key.toLowerCase() === "s") id = "sides";
    else if (!e.shiftKey && e.key.toLowerCase() === "t") id = "tidy";
    else if (!e.shiftKey && e.key.toLowerCase() === "b") id = "select";
    if (!id || !this.allowed(id, c, node)) return;
    if (!e.repeat || arrows[e.key]) this.run(id, c, node);
    return false;
  }
}

class BranchSettings extends PluginSettingTab {
  getControlValue(key) {
    return this.plugin.options[key];
  }
  async setControlValue(key, value) {
    this.plugin.options[key] = value;
    for (const [canvas, guide] of this.plugin.guides) {
      renderGuide(guide, this.plugin.options, () => this.plugin.toggleMap(canvas));
      if (key === "flexibleArrows") for (const edge of canvas.edges.values()) canvas.markMoved(edge);
    }
    await this.plugin.saveData(this.plugin.options);
    if (key === "dragBranch") this.update();
  }
  getSettingDefinitions() {
    const mod = Platform.isMacOS ? "⌘" : "Ctrl";
    return [
      {
        name: "Branch direction",
        desc: "Default direction for new trees and arranged branches. Children follow existing branches.",
        control: {
          type: "dropdown",
          key: "direction",
          options: { both: "Both sides", right: "Right", bottom: "Down", left: "Left", top: "Up" }
        }
      },
      {
        name: "Auto layout for new trees",
        desc: "Starts when you add a first child or create a standalone card. Press A to switch an existing tree. Moving a branch by hand switches its tree to free-form.",
        control: { type: "toggle", key: "autoLayout" }
      },
      {
        name: "Drag descendants with their parent",
        desc: "Hold " + mod + " while dragging to move just the card. Manual selections still work.",
        control: { type: "toggle", key: "dragBranch" }
      },
      {
        name: "Flexible arrows",
        desc: "Connect the facing sides as cards move. Turn off to show the original attachment points.",
        control: { type: "toggle", key: "flexibleArrows" }
      },
      {
        name: "Fit text while typing",
        desc: "Grow or shrink edited cards up to 480 px wide, then wrap. Existing cards keep their size until edited.",
        control: { type: "toggle", key: "autoFit" }
      },
      {
        name: "Canvas shortcuts",
        desc: "Turn off to assign your own keys under Hotkeys → Canvas Branches.",
        control: { type: "toggle", key: "keys" }
      },
      {
        name: "Show shortcut guide",
        desc: "Pin the built-in shortcuts below each canvas title while Canvas shortcuts are on.",
        control: { type: "toggle", key: "guide" }
      },
      {
        type: "group",
        heading: "Mind map",
        items: [
          {
            name: "Depth colors and screenshot paste",
            desc: "Press M on a canvas to color topics by depth. Select a text card and paste a screenshot to connect an image from your attachment folder. Paste inside the editor for an inline image."
          }
        ]
      },
      {
        type: "group",
        heading: "Keyboard reference",
        items: shortcuts(this.plugin.options, Platform.isMacOS).map(([key, , action]) => ({
          name: action,
          searchable: false,
          render: setting => {
            setting.controlEl.createEl("kbd", { text: key });
          }
        }))
      }
    ];
  }
}
module.exports = CanvasBranches;
