// Run with node --test branches.test.cjs. No Obsidian process or vault writes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");
const ItemView = class {};
const { graph, depths, arrange, toggleSides, nearest, place, resize, shift, commentPreset, arrowSides, flexibleEdge, shortenCurve, measureCard, syncScroll, syncEditorScroll, reflowWidthAndHeight, reflowableNode, pruneEmpty, CanvasBranches, BranchSettings } = vm.runInNewContext(
  source + "\n;({ graph, depths, arrange, toggleSides, nearest, place, resize, shift, commentPreset, arrowSides, flexibleEdge, shortenCurve, measureCard, syncScroll, syncEditorScroll, reflowWidthAndHeight, reflowableNode, pruneEmpty, CanvasBranches, BranchSettings })",
  {
    module: {},
    require: () => ({
      Plugin: class {},
      PluginSettingTab: class { constructor(app, plugin) { this.app = app; this.plugin = plugin; } },
      ItemView,
      Platform: { isMacOS: false }
    })
  }
);

test("the three children in the screenshot leave through three different sides", () => {
  const [parent, note, other, features, root] = board([
    [370,365,190,60], [340,240,100,60], [620,240,180,80], [280,470,260,230], [-200,-90,260,110]
  ], []).list;
  const route = (from, to) => Array.from(arrowSides(from, to, "right", "left"));
  assert.deepEqual(route(parent, note), ["top", "bottom"]);
  assert.deepEqual(route(parent, other), ["right", "bottom"]);
  assert.deepEqual(route(parent, features), ["bottom", "top"]);
  assert.deepEqual(route(root, parent), ["right", "left"]);
  assert.deepEqual(route(features, parent), ["top", "bottom"]);
});

test("moving cards changes visible ports while retaining the stored side and arrow direction", () => {
  const c = board([[0,0],[300,0]],[[0,1,"right",true]]);
  const edge = c.edges[0];
  c.canvasEl = { classList: { contains: () => false } };
  edge.canvas = c;
  const original = edge.getBBox = edge.updatePath = () => [edge.from.side, edge.to.side];
  const options = { flexibleArrows: true };
  const restore = flexibleEdge(edge, options);
  for (const [x,y,a,b] of [[300,0,"right","left"],[-300,0,"left","right"],[0,200,"bottom","top"],[0,-200,"top","bottom"]]) {
    c.list[1].moveTo({x,y});
    assert.deepEqual(edge.getBBox(), [a,b]);
    assert.deepEqual(edge.updatePath(), [a,b]);
    assert.deepEqual([edge.from.side,edge.to.side,edge.from.end],["right","left","arrow"]);
  }
  edge.unknownData = { fromFloating: true };
  assert.deepEqual(edge.updatePath(), ["right","left"]);
  edge.unknownData = {};
  options.flexibleArrows = false;
  assert.deepEqual(edge.updatePath(), ["right","left"]);
  restore();
  assert.equal(edge.getBBox,original);
  assert.equal(edge.updatePath,original);
});

test("close neighbors have matching visible and clickable curves without backwards handles", () => {
  const bezier = { from: { x: 0, y: 0 }, to: { x: 20, y: 30 },
    cp1: { x: 0, y: 70 }, cp2: { x: 20, y: -40 }, path: "M0,0 C0,70 20,-40 20,30" };
  const path = () => ({ d: "M0 -7 L0 0 " + bezier.path, getAttribute() { return this.d; }, setAttribute(_, d) { this.d = d; } });
  const display = path(), interaction = path();
  shortenCurve({ bezier, path: { display, interaction } });
  assert.equal(bezier.path, "M0,0 C0,15 20,15 20,30");
  assert.equal(display.d, "M0 -7 L0 0 " + bezier.path);
  assert.equal(interaction.d, display.d);
});

test("comment preset round-trips the size and leaves content, position and manual colors intact", () => {
  const card = { type: "text", text: "See [[Note]]", color: "5", x: 7, y: -3, width: 310, height: 140 };
  const styled = commentPreset(card, { width: 130, height: 60 });
  assert.equal(styled.canvasBranchesComment, true);
  assert.deepEqual([styled.width, styled.height], [130, 60]);
  assert.deepEqual([styled.text, styled.color, styled.x, styled.y], [card.text, "5", 7, -3]);
  const saved = JSON.parse(JSON.stringify(styled));
  saved.text = "Edited while styled";
  assert.deepEqual({ ...commentPreset(saved) }, { ...card, text: saved.text });
});

test("earlier comments without a saved size keep their current dimensions", () => {
  const card = { text: "Aside", width: 180, height: 80 };
  assert.deepEqual({ ...commentPreset({ ...card, canvasBranchesComment: true }) }, card);
  assert.deepEqual({ ...commentPreset(commentPreset(card, null)) }, card);
});

function board(rects, links) {
  const nodes = rects.map(([x, y, width = 180, height = 80], id) => ({
    id, x, y, width, height,
    get rect() { return { x: this.x, y: this.y, width: this.width, height: this.height }; },
    getData() { return { type: "text", ...this.rect }; },
    moveTo(pos) { Object.assign(this, pos); },
    moveAndResize(pos) { Object.assign(this, pos); }
  }));
  const edges = links.map(([a, b, side = "right", reverse]) => ({
    from: { node: nodes[a], side, end: reverse ? "arrow" : "none" },
    to: { node: nodes[b], side: "left", end: reverse ? "none" : "arrow" },
    getData() { return { label: "preserved" }; },
    setData(data) {
      assert.equal(data.label, "preserved");
      this.from.side = data.fromSide;
      this.to.side = data.toSide;
    }
  }));
  return { nodes: new Map(nodes.entries()), edges, list: nodes, x: 0, y: 0 };
}

test("color depth starts at each root and uses the shortest directed path", () => {
  const c = board(Array.from({ length: 7 }, () => [0,0]),
    [[0,1],[1,2],[2,3],[3,4],[5,3],[6,4,"right",true]]);
  const levels = depths(c,graph(c));
  assert.deepEqual(c.list.map(n => levels.get(n)), [0,1,2,1,2,0,3]);
});

test("isolated cycles get stable depths across changes in stacking order", () => {
  const c = board([[0,0],[0,0],[0,0]],[[1,2],[2,0],[0,1]]);
  for (let i=0;i<2;i++) {
    const levels = depths(c,graph(c));
    assert.deepEqual(c.list.map(n => levels.get(n)), [0,1,2]);
    c.nodes = new Map([...c.nodes].reverse());
  }
});

test("placement accounts for image size before it creates the file card", () => {
  const c = board([[0,0],[-400,0,120,180]],[]);
  const { pos, size } = place(c, graph(c), c.list[0], "child", "left", {width:320,height:240});
  assert.equal(pos.x + size.width,-100);
  assert.ok(pos.y >= 180 || pos.y + size.height <= 0);
});

test("cycles, shared children and reversed arrows move each descendant once", () => {
  const c = board(Array.from({ length: 6 }, () => [0,0]),
    [[0,1],[1,2],[1,3],[2,4],[3,4],[4,2],[5,4,"right",true]]);
  const g = graph(c);
  shift(g.branch(c.list[1]), 20, -40);
  assert.deepEqual(c.list.map(n => n.x), [0,20,20,20,20,20]);
  assert.equal(g.rootOf(c.list[5]), c.list[0]);
});

test("root balances new branches, sibling stays on the same side", () => {
  const c = board([[0,0],[280,0]], [[0,1]]);
  const g = graph(c);
  const child = place(c, g, c.list[0], "child", "both");
  assert.equal(child.side, "left");
  assert.ok(child.pos.x < 0);
  const sibling = place(c, g, c.list[1], "sibling", "both");
  assert.equal(sibling.parent, c.list[0]);
  assert.equal(sibling.side, "right");
  assert.ok(sibling.pos.y > 80);
});

test("toggling sides balances by height, keeps the order and round-trips", () => {
  // Four main branches on the right; the first has three children, and the
  // arrow of the last one points back at the root.
  const c = board([[0,0],[280,0],[280,200],[280,400],[280,600],[560,0],[560,120],[560,240]],
    [[0,1],[0,2],[0,3],[4,0,"right",true],[1,5],[1,6],[1,7]]);
  const root = c.list[0];
  let layout;
  root.setData = data => { layout = data.canvasBranchesLayout; };
  const toggle = oneSide => {
    const direction = toggleSides(graph(c), root, oneSide);
    arrange(graph(c), root, direction);
    assert.equal(layout, direction);
    return direction;
  };
  const column = test => c.list.slice(1,5).filter(test).sort((a,b) => a.y - b.y).map(n => n.id);

  // The reversed arrow starts out attached to the root's left side.
  assert.equal(toggle("right"), "right");
  assert.deepEqual(column(n => n.x > 0), [1,2,3,4]);
  assert.equal(toggle("right"), "both");
  assert.deepEqual(column(n => n.x > 0), [1]);
  assert.deepEqual(column(n => n.x < 0), [2,3,4]);
  assert.ok(c.list.slice(5).every(n => n.x > c.list[1].x));
  const balanced = c.list.map(n => n.rect);

  assert.equal(toggle("right"), "right");
  assert.deepEqual(column(n => n.x > 0), [1,2,3,4]);
  assert.equal(toggle("right"), "both");
  assert.deepEqual(c.list.map(n => n.rect), balanced);
  assert.equal(toggle("left"), "left");
  assert.deepEqual(column(n => n.x < 0), [1,2,3,4]);
  assert.deepEqual([root.x, root.y], [0,0]);
});

test("toggling sides leaves a card without children alone", () => {
  const c = board([[0,0]], []);
  assert.equal(toggleSides(graph(c), c.list[0], "right"), null);
});

test("navigation prefers the aligned neighbor without moving cards", () => {
  const c = board([[0,0],[310,0],[100,250],[-310,0]],[]);
  assert.equal(nearest(c,c.list[0],"right"), c.list[1]);
  assert.equal(nearest(c,c.list[0],"left"), c.list[3]);
  assert.equal(nearest(c,c.list[0],"top"), null);
});

test("free-form growth clears a connected branch and leaves unrelated cards alone", () => {
  const c = board([[0,0],[280,0],[560,0],[0,700]], [[0,1],[1,2]]);
  resize(c,c.list[0],400,100);
  assert.deepEqual(c.list.map(n => n.x),[0,440,720,0]);
  assert.equal(c.list[3].y,700);
});

for (const direction of ["both","right","left","top","bottom"]) {
  test("layout " + direction + " anchors the root and avoids overlap across uneven subtrees", () => {
    const rects = Array.from({length: 80}, (_,i) => [7,11+i,180+i%6*40,80+i%5*60]);
    const links = rects.slice(1).map((_,i) => [Math.floor(i/3),i+1,i%2 ? "left" : "right"]);
    const c = board(rects, links);
    const root = c.list[0];
    arrange(graph(c),root,direction);
    assert.deepEqual([root.x,root.y],[7,11]);
    if (direction === "both") assert.ok(c.list[1].x > 7 && c.list[2].x < 7);
    for (const a of c.list) for (const b of c.list.slice(a.id+1)) {
      assert.ok(a.x+a.width <= b.x || b.x+b.width <= a.x ||
        a.y+a.height <= b.y || b.y+b.height <= a.y);
    }
    const before = c.list.map(n=>n.rect);
    arrange(graph(c),root,direction);
    assert.deepEqual(c.list.map(n=>n.rect),before);
  });
}

test("measureCard sizes preview and edit cards to 40px without scrollbar wrapping", () => {
  const mkClassList = () => {
    const set = new Set();
    return { add: (...xs) => xs.forEach(x => set.add(x)), remove: (...xs) => xs.forEach(x => set.delete(x)), has: x => set.has(x) };
  };
  const makeDoc = (charWidth, border) => ({
    defaultView: {
      getComputedStyle: target => target.isBox
        ? { borderLeftWidth: border + "px", borderRightWidth: border + "px", borderTopWidth: border + "px", borderBottomWidth: border + "px" }
        : { font: "16px sans-serif" }
    },
    createElement: () => ({ getContext: () => ({ measureText: s => ({ width: s.length * charWidth }) }) })
  });
  const doc = makeDoc(7.2, 2);
  const el = {
    isConnected: true, clientWidth: 100, ownerDocument: doc,
    style: { height: "", width: "" }, classList: mkClassList(),
    get scrollHeight() {
      // Simulate a focused card that would wrap to 2 lines if measured without
      // .cb-measuring (scrollbar takes 12px) or without updating width first.
      const w = parseFloat(this.style.width) || 100;
      const effective = this.classList.has("cb-measuring") ? w : w - 12;
      return effective - 24 < 15 * 7.2 ? 48 : 24;
    }
  };
  const node = {
    id: "n1", width: 250, height: 60, text: "this one is new",
    nodeEl: {
      classList: mkClassList(), ownerDocument: doc,
      matches: () => true, querySelector: () => ({ isBox: true })
    },
    child: { previewMode: { renderer: { previewEl: el } } }
  };
  node.canvas = { readonly: false, nodes: new Map([["n1", node]]) };
  assert.deepEqual({ ...measureCard(node) }, { width: 144, height: 40 });
  assert.equal(el.classList.has("cb-measuring"), false);
  assert.deepEqual([el.style.width, el.style.height], ["", ""]);
  assert.equal(node.nodeEl.classList.has("cb-text"), true);

  // Edit mode matches preview height (including subpixel fractions like 24.2px).
  node.child.editMode = {
    cm: { contentDOM: { isConnected: true, clientWidth: 140, ownerDocument: doc }, state: { doc: { toString: () => "this one is new" } }, contentHeight: 24.2 }
  };
  assert.deepEqual({ ...measureCard(node) }, { width: 144, height: 40 });

  // Empty card keeps default height instead of collapsing to minCard.
  node.child.editMode.cm.state.doc.toString = () => "";
  node.child.editMode.cm.contentHeight = 0;
  assert.deepEqual({ ...measureCard(node) }, { width: 100, height: 40 });
});

test("free-form sibling searches both directions instead of bulldozing past unrelated branches", () => {
  // Parent on the left, three right-side siblings stacked vertically, plus an unrelated branch below.
  const c = board([
    [824, 42, 288, 60],   // 0: parent
    [1212, -78, 136, 60], // 1: top sibling
    [1212, 8, 284, 68],   // 2: middle sibling
    [1212, 102, 100, 60], // 3: bottom sibling
    [1092, 242, 220, 72]  // 4: unrelated branch below
  ], [[0, 1], [0, 2], [0, 3]]);
  const top = place(c, graph(c), c.list[1], "sibling", "both");
  assert.deepEqual([top.pos.x, top.pos.y], [1212, -158]);
});

test("free-form sibling falls back off-axis when both sides of its row are congested", () => {
  // Parent above; target card boxed in on the left and by a long row of cards to the right.
  const c = board([
    [-84, 92, 164, 60],   // 0: parent (building Skills)
    [-280, 300, 172, 56], // 1: target (leaning into AI)
    [-520, 276, 136, 48], // 2: left sibling
    [-900, 188, 260, 112],// 3: left subtree
    [-6, 346, 344, 60],   // 4: right sibling
    [434, 310, 220, 192], // 5: right link card
    [858, 222, 168, 68],  // 6: unrelated branch
    [1092, 242, 220, 72], // 7: unrelated branch
    [1354, 298, 144, 48], // 8: far-right leaf
    [-280, 460, 288, 48]  // 9: child below target
  ], [[0, 1, "bottom"], [0, 2, "bottom"], [0, 4, "bottom"], [1, 9, "bottom"]]);
  const res = place(c, graph(c), c.list[1], "sibling", "both");
  assert.equal(res.parent, c.list[0]);
  assert.equal(res.side, "bottom");
  // Stays locally above the target and below the parent, not teleported to x=1538 or x=-1100.
  assert.ok(res.pos.x > -400 && res.pos.x < 0);
  assert.ok(res.pos.y >= c.list[0].y + c.list[0].height + 40);
  for (const o of c.list) {
    assert.ok(res.pos.x + res.size.width <= o.x || o.x + o.width <= res.pos.x ||
      res.pos.y + res.size.height <= o.y || o.y + o.height <= res.pos.y);
  }
});

test("free-form placement respects the visual side when flexible arrows are enabled", () => {
  // Stored as fromSide="right", but the child was dragged directly below its parent.
  const c = board([[0, 0, 200, 60], [20, 200, 200, 60]], [[0, 1, "right"]]);
  const flex = place(c, graph(c), c.list[1], "sibling", "both", { width: 160, height: 40 }, true);
  assert.equal(flex.side, "bottom");
  assert.equal(flex.pos.y, 200);
  assert.equal(flex.pos.x, 260);
  const fixed = place(c, graph(c), c.list[1], "sibling", "both", { width: 160, height: 40 }, false);
  assert.equal(fixed.side, "right");
  assert.equal(fixed.pos.x, 20);
  assert.equal(fixed.pos.y, 300);
});

test("tall cards stay aligned when space is open right above or below them", () => {
  const c = board([
    [-120, -420, 420, 380], // 0: parent
    [560, -1014, 940, 784], // 1: tall image child
    [510, -220, 1039, 522]  // 2: obstacle directly below
  ], [[0, 1, "right"]]);
  const res = place(c, graph(c), c.list[1], "sibling", "both");
  assert.equal(res.pos.x, 560);
  assert.equal(res.pos.y, -1094);
});

test("auto-layout placement still appends children and inserts siblings right after the selection", () => {
  const c = board([[0, 0, 180, 60], [280, 0, 180, 60], [280, 100, 180, 60]], [[0, 1], [0, 2]]);
  c.list[0].getData = () => ({ type: "text", ...c.list[0].rect, canvasBranchesLayout: "right" });
  const sib = place(c, graph(c), c.list[1], "sibling", "both");
  assert.equal(sib.pos.y, 1);
  const child = place(c, graph(c), c.list[0], "child", "both");
  assert.equal(child.pos.y, 200);
});

test("syncScroll disables scrolling and resets scrollTop on short cards, allowing it only for long overflowing text", () => {
  const mkClassList = () => {
    const set = new Set();
    return {
      toggle: (cls, force) => (force ? set.add(cls) : set.delete(cls)),
      has: cls => set.has(cls)
    };
  };
  const el = { isConnected: true, scrollHeight: 40, clientHeight: 36, scrollTop: 12 };
  const node = { nodeEl: { classList: mkClassList() }, child: { previewMode: { renderer: { previewEl: el } } } };

  // Short card: never scrollable, scrollTop reset to 0.
  syncScroll(node);
  assert.equal(node.nodeEl.classList.has("cb-scrollable"), false);
  assert.equal(el.scrollTop, 0);

  // Medium card slightly overflowing (still <= 360px): still not scrollable.
  el.scrollHeight = 160; el.clientHeight = 90; el.scrollTop = 20;
  syncScroll(node);
  assert.equal(node.nodeEl.classList.has("cb-scrollable"), false);
  assert.equal(el.scrollTop, 0);

  // Long card (> 360px) that overflows: scrollable, keeps scrollTop.
  el.scrollHeight = 520; el.clientHeight = 240; el.scrollTop = 80;
  syncScroll(node);
  assert.equal(node.nodeEl.classList.has("cb-scrollable"), true);
  assert.equal(el.scrollTop, 80);

  // Long card resized tall enough to fit all content: disables scrollbar and resets scrollTop.
  el.clientHeight = 520;
  syncScroll(node);
  assert.equal(node.nodeEl.classList.has("cb-scrollable"), false);
  assert.equal(el.scrollTop, 0);

  // Editor iframe follows the same rule.
  const scroller = { clientHeight: 36, scrollTop: 10, classList: mkClassList() };
  syncEditorScroll({ contentHeight: 40, scrollDOM: scroller });
  assert.equal(scroller.classList.has("cb-scrollable"), false);
  assert.equal(scroller.scrollTop, 0);
  scroller.clientHeight = 200; scroller.scrollTop = 40;
  syncEditorScroll({ contentHeight: 500, scrollDOM: scroller });
  assert.equal(scroller.classList.has("cb-scrollable"), true);
  assert.equal(scroller.scrollTop, 40);
});

test("pruneEmpty removes an empty draft card, restores selection, and reverts firstBranch auto-layout", () => {
  const c = board([[0, 0, 180, 60], [280, 0, 160, 40]], [[0, 1]]);
  const [parent, draft] = c.list;
  parent.text = "Topic";
  draft.text = "   ";
  let parentData = { type: "text", ...parent.rect, canvasBranchesLayout: "both" };
  parent.getData = () => ({ ...parentData });
  parent.setData = next => { parentData = { ...next }; };
  c.selection = new Set([draft]);
  c.getEdgesForNode = n => c.edges.filter(e => e.from.node === n || e.to.node === n);
  c.removeEdge = e => { const i = c.edges.indexOf(e); if (i >= 0) c.edges.splice(i, 1); };
  c.removeNode = n => { c.nodes.delete(n.id); c.selection.delete(n); };
  c.selectOnly = n => { c.selection = new Set([n]); };
  let saved = 0, history = 0;
  c.requestSave = () => { saved++; };
  c.requestPushHistory = { run: () => { history++; } };

  const res = pruneEmpty(c, draft, { returnTo: parent, parent, firstBranch: true });
  assert.deepEqual({ ...res }, { removed: true, wasSelected: true, back: parent });
  assert.equal(c.nodes.has(draft.id), false);
  assert.equal(c.edges.length, 0);
  assert.equal(parent.getData().canvasBranchesLayout, undefined);
  assert.deepEqual([...c.selection], [parent]);
  assert.equal(saved, 1);
  assert.equal(history, 0);
});

test("pruneEmpty keeps cards with text or children, respects click-away selection, and pushes history for non-drafts", () => {
  const c = board([[0, 0, 180, 60], [280, 0, 160, 40], [540, 0, 160, 40], [280, 120, 160, 40]], [[0, 1], [1, 2], [0, 3]]);
  const [root, emptyParent, leaf, other] = c.list;
  root.text = "Root";
  emptyParent.text = "";
  leaf.text = "";
  other.text = "Keep me";
  c.selection = new Set([other]);
  c.getEdgesForNode = n => c.edges.filter(e => e.from.node === n || e.to.node === n);
  c.removeEdge = e => { const i = c.edges.indexOf(e); if (i >= 0) c.edges.splice(i, 1); };
  c.removeNode = n => { c.nodes.delete(n.id); c.selection.delete(n); };
  c.selectOnly = n => { c.selection = new Set([n]); };
  let history = 0;
  c.requestSave = () => {};
  c.requestPushHistory = { run: () => { history++; } };

  // Never delete a card with children or non-empty text.
  assert.equal(pruneEmpty(c, emptyParent, null), null);
  assert.equal(pruneEmpty(c, other, null), null);
  assert.equal(c.nodes.has(emptyParent.id), true);

  // Removing an unselected empty leaf does not steal selection from `other`, and pushes history for non-drafts.
  const res = pruneEmpty(c, leaf, null);
  assert.deepEqual({ ...res }, { removed: true, wasSelected: false, back: emptyParent });
  assert.equal(c.nodes.has(leaf.id), false);
  assert.deepEqual([...c.selection], [other]);
  assert.equal(history, 1);
});

test("pruneEmpty re-arranges an auto-layout tree after removing an aborted sibling", () => {
  const c = board([[0, 0, 180, 60], [280, -50, 180, 60], [280, 50, 160, 40]], [[0, 1], [0, 2]]);
  const [root, sibling, draft] = c.list;
  root.text = "Root";
  sibling.text = "Keep";
  draft.text = "";
  root.getData = () => ({ type: "text", ...root.rect, canvasBranchesLayout: "right" });
  c.selection = new Set([draft]);
  c.getEdgesForNode = n => c.edges.filter(e => e.from.node === n || e.to.node === n);
  c.removeEdge = e => { const i = c.edges.indexOf(e); if (i >= 0) c.edges.splice(i, 1); };
  c.removeNode = n => { c.nodes.delete(n.id); c.selection.delete(n); };
  c.selectOnly = n => { c.selection = new Set([n]); };
  c.requestSave = () => {};

  const res = pruneEmpty(c, draft, { returnTo: sibling, parent: root, firstBranch: false });
  assert.deepEqual({ ...res }, { removed: true, wasSelected: true, back: sibling });
  assert.deepEqual([...c.selection], [sibling]);
  // Remaining child snaps back to center vertically with root (y = 0).
  assert.equal(sibling.y, 0);
});

test("reflowWidthAndHeight grows height when narrowed, slims when widened, and stops before weird proportions", () => {
  // Simulate ~450px of single-line text wrapping at (width - 28)px per line, 24px/line + 16px chrome.
  const measure = w => Math.ceil(450 / Math.max(16, w - 28)) * 24 + 16;
  const state = { startWidth: 480, lastValidWidth: null, cutoff: null };

  // Narrowing grows height to keep all text visible.
  assert.deepEqual({ ...reflowWidthAndHeight(480, measure, state) }, { width: 480, height: 40 });
  assert.deepEqual({ ...reflowWidthAndHeight(260, measure, state) }, { width: 260, height: 64 });
  assert.deepEqual({ ...reflowWidthAndHeight(180, measure, state) }, { width: 180, height: 88 });

  // Dragging way too narrow hits the pleasant-proportion cutoff (~1.5:1) instead of turning into a skinny strip.
  const cut = reflowWidthAndHeight(40, measure, state);
  assert.ok(cut.width >= 100 && cut.width <= 140);
  assert.ok(cut.height <= Math.round(cut.width * 1.5));
  assert.equal(cut.height, measure(cut.width));
  // Further narrowing stays pinned at the cutoff without clipping.
  assert.deepEqual({ ...reflowWidthAndHeight(28, measure, state) }, { ...cut });

  // Widening back smoothly slims the card down again.
  assert.deepEqual({ ...reflowWidthAndHeight(260, measure, state) }, { width: 260, height: 64 });
  assert.deepEqual({ ...reflowWidthAndHeight(480, measure, state) }, { width: 480, height: 40 });

  // Very long note (> 480px even at startWidth) caps height instead of freezing width.
  const huge = w => Math.ceil(10000 / Math.max(16, w - 28)) * 24 + 16;
  const hugeState = { startWidth: 480, lastValidWidth: null, cutoff: null };
  assert.deepEqual({ ...reflowWidthAndHeight(360, huge, hugeState) }, { width: 360, height: 480 });
  assert.deepEqual({ ...reflowWidthAndHeight(200, huge, hugeState) }, { width: 200, height: 300 });
});

test("reflowableNode anchors edges properly during horizontal drag and restores on Escape/pointerup", () => {
  const listeners = new Map();
  const win = {
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: (t) => listeners.delete(t),
    getComputedStyle: target => target.isBox
      ? { borderLeftWidth: "2px", borderRightWidth: "2px", borderTopWidth: "2px", borderBottomWidth: "2px" }
      : { font: "16px sans-serif" }
  };
  const doc = { defaultView: win };
  const mkClassList = () => {
    const set = new Set();
    return { add: (...xs) => xs.forEach(x => set.add(x)), remove: (...xs) => xs.forEach(x => set.delete(x)), toggle: (c, f) => (f ? set.add(c) : set.delete(c)), has: x => set.has(x) };
  };
  const previewEl = {
    isConnected: true, clientWidth: 476, clientHeight: 36, scrollTop: 0,
    style: { height: "", width: "" }, classList: mkClassList(),
    get scrollHeight() {
      const w = parseFloat(this.style.width) || 476;
      return Math.ceil(450 / Math.max(16, w - 24)) * 24;
    }
  };
  const node = {
    id: "n1", x: 100, y: 200, width: 480, height: 40, text: "a somewhat longer sentence for testing reflow",
    getData() { return { type: "text" }; },
    nodeEl: { classList: mkClassList(), ownerDocument: doc, matches: () => true, querySelector: () => ({ isBox: true }) },
    child: { previewMode: { renderer: { previewEl } } },
    canvas: { readonly: false, wrapperEl: { ownerDocument: doc } },
    moveAndResize(r) { Object.assign(this, r); },
    onResizePointerdown() {}
  };
  const restore = reflowableNode(node, { autoFit: true });

  // Dragging right edge narrower keeps left edge fixed and vertical center fixed.
  node.onResizePointerdown({ isPrimary: true, button: 0 }, "right");
  node.moveAndResize({ x: 100, y: 200, width: 260, height: 40 });
  assert.deepEqual([node.x, node.y, node.width, node.height], [100, 188, 260, 64]);

  // Dragging back wider slims height back to 40 and restores vertical center.
  node.moveAndResize({ x: 100, y: 200, width: 480, height: 40 });
  assert.deepEqual([node.x, node.y, node.width, node.height], [100, 200, 480, 40]);

  // pointerup cleans up listeners and restores moveAndResize.
  listeners.get("pointerup")();
  assert.equal(listeners.size, 0);

  // Dragging left edge narrower anchors right edge (100 + 480 = 580).
  node.onResizePointerdown({ isPrimary: true, button: 0 }, "left");
  node.moveAndResize({ x: 320, y: 200, width: 260, height: 40 });
  assert.deepEqual([node.x, node.y, node.width, node.height], [320, 188, 260, 64]);

  // Escape releases wrapper before Obsidian's cancel restores original rect.
  listeners.get("keydown")({ key: "Escape" });
  node.moveAndResize({ x: 100, y: 200, width: 480, height: 40 });
  assert.deepEqual([node.x, node.y, node.width, node.height], [100, 200, 480, 40]);

  restore();
});

test("canvas() resolves the active canvas view via getActiveViewOfType without workspace.activeLeaf", () => {
  const fakeCanvas = { id: "c1" };
  let requestedType = null;
  let activeView = { getViewType: () => "canvas", canvas: fakeCanvas };
  const plugin = Object.create(CanvasBranches.prototype);
  plugin.app = {
    workspace: {
      getActiveViewOfType(type) {
        requestedType = type;
        return activeView;
      }
    }
  };
  assert.equal(plugin.canvas(), fakeCanvas);
  assert.equal(requestedType, ItemView);

  activeView = { getViewType: () => "markdown" };
  assert.equal(plugin.canvas(), null);

  activeView = null;
  assert.equal(plugin.canvas(), null);
});

test("BranchSettings exposes declarative definitions, persists changes, and refreshes canvas guides/edges", async () => {
  let saved = null, updated = 0, marked = 0, rendered = 0;
  const edge = { id: "e1" };
  const canvas = { edges: new Map([["e1", edge]]), markMoved: () => { marked++; } };
  const guide = { empty: () => { rendered++; }, hidden: false };
  const plugin = {
    options: { direction: "both", autoLayout: true, dragBranch: true, autoFit: true, keys: false, guide: true, maps: [], flexibleArrows: true },
    guides: new Map([[canvas, guide]]),
    toggleMap: () => {},
    saveData: async data => { saved = { ...data }; }
  };
  const tab = new BranchSettings({}, plugin);
  tab.update = () => { updated++; };

  const defs = tab.getSettingDefinitions();
  assert.equal(defs[0].control.type, "dropdown");
  assert.equal(defs[0].control.key, "direction");
  assert.equal(tab.getControlValue("direction"), "both");

  await tab.setControlValue("flexibleArrows", false);
  assert.equal(plugin.options.flexibleArrows, false);
  assert.equal(saved.flexibleArrows, false);
  assert.equal(marked, 1);
  assert.equal(rendered, 1);
  assert.equal(updated, 0);

  await tab.setControlValue("dragBranch", false);
  assert.equal(updated, 1);
});
