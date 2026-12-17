// Run with node --test branches.test.cjs. No Obsidian process or vault writes.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "main.js"), "utf8");
const { graph, depths, arrange, nearest, place, resize, shift, commentPreset, arrowSides, flexibleEdge, shortenCurve } = vm.runInNewContext(
  source + "\n;({ graph, depths, arrange, nearest, place, resize, shift, commentPreset, arrowSides, flexibleEdge, shortenCurve })",
  { module: {}, require: () => ({ Plugin: class {}, PluginSettingTab: class {} }) }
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
  assert.ok(pos.y >= 180);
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
