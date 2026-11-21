import { rng } from "../math";

/**
 * Model adapters for QuantMLResearchService. All four baselines are implemented in plain
 * TypeScript (no external ML dependency), deterministic for a given seed. Binary target: 1 = up.
 */

export type Hyper = Record<string, number>;

export interface TrainedModel {
  type: string;
  params: Hyper;
  predictProba: (x: number[]) => number;
  /** Mean impurity decrease per feature (trees) or |standardised coefficient| (logistic). */
  importance: number[] | null;
  coefficients: number[] | null;
  intercept: number | null;
  /** JSON-serialisable parameters for the registry artifact. */
  artifact: unknown;
}

export interface ModelAdapter {
  type: "logistic" | "tree" | "forest" | "gbm";
  label: string;
  available: boolean;
  unavailableReason: string | null;
  grid: Hyper[];
  fit: (X: number[][], y: number[], params: Hyper, seed: number) => TrainedModel;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, z))));

/* Logistic regression — full-batch gradient descent with L2 penalty. */
export function fitLogistic(X: number[][], y: number[], p: Hyper): TrainedModel {
  const n = X.length;
  const k = X[0]?.length ?? 0;
  const w = new Array<number>(k).fill(0);
  let b = 0;
  const lr = p["lr"] ?? 0.1;
  const l2 = p["l2"] ?? 0.01;
  const iters = p["iterations"] ?? 300;
  for (let it = 0; it < iters; it++) {
    const gw = new Array<number>(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const row = X[i]!;
      let z = b;
      for (let j = 0; j < k; j++) z += w[j]! * row[j]!;
      const e = sigmoid(z) - y[i]!;
      gb += e;
      for (let j = 0; j < k; j++) gw[j]! += e * row[j]!;
    }
    b -= (lr * gb) / n;
    for (let j = 0; j < k; j++) w[j]! -= lr * (gw[j]! / n + l2 * w[j]!);
  }
  return {
    type: "logistic",
    params: p,
    predictProba: (x) => sigmoid(b + x.reduce((s, v, j) => s + v * w[j]!, 0)),
    importance: w.map(Math.abs),
    coefficients: w,
    intercept: b,
    artifact: { w, b },
  };
}

/* CART trees ----------------------------------------------------------------- */

interface Node {
  feature: number;
  threshold: number;
  left: Node | null;
  right: Node | null;
  value: number;
  n: number;
}

interface TreeOpts {
  maxDepth: number;
  minLeaf: number;
  criterion: "gini" | "mse";
  mtry: number | null;
  rand: () => number;
  /** For gbm Newton leaves: hessian per sample. */
  hess?: number[];
}

function leafValue(idx: number[], y: number[], o: TreeOpts): number {
  if (o.criterion === "gini") return idx.reduce((s, i) => s + y[i]!, 0) / idx.length;
  if (o.hess) {
    const g = idx.reduce((s, i) => s + y[i]!, 0);
    const h = idx.reduce((s, i) => s + o.hess![i]!, 0);
    return h > 1e-12 ? g / h : 0;
  }
  return idx.reduce((s, i) => s + y[i]!, 0) / idx.length;
}

function impurity(sum: number, sumSq: number, n: number, crit: "gini" | "mse"): number {
  if (n === 0) return 0;
  const m = sum / n;
  return crit === "gini" ? 2 * m * (1 - m) * n : sumSq - (sum * sum) / n;
}

function buildTree(X: number[][], y: number[], idx: number[], depth: number, o: TreeOpts, imp: number[]): Node {
  const value = leafValue(idx, y, o);
  const node: Node = { feature: -1, threshold: 0, left: null, right: null, value, n: idx.length };
  if (depth >= o.maxDepth || idx.length < 2 * o.minLeaf) return node;
  const k = X[0]!.length;
  let feats = Array.from({ length: k }, (_, j) => j);
  if (o.mtry !== null && o.mtry < k) {
    for (let i = feats.length - 1; i > 0; i--) {
      const j = Math.floor(o.rand() * (i + 1));
      [feats[i], feats[j]] = [feats[j]!, feats[i]!];
    }
    feats = feats.slice(0, o.mtry);
  }
  let totS = 0;
  let totQ = 0;
  for (const i of idx) {
    totS += y[i]!;
    totQ += y[i]! * y[i]!;
  }
  const parent = impurity(totS, totQ, idx.length, o.criterion);
  let best = { gain: 1e-12, f: -1, thr: 0 };
  for (const f of feats) {
    const sorted = [...idx].sort((a, b) => X[a]![f]! - X[b]![f]!);
    let ls = 0;
    let lq = 0;
    for (let p = 0; p < sorted.length - 1; p++) {
      const i = sorted[p]!;
      ls += y[i]!;
      lq += y[i]! * y[i]!;
      const nl = p + 1;
      const nr = sorted.length - nl;
      const v = X[i]![f]!;
      const nv = X[sorted[p + 1]!]![f]!;
      if (v === nv || nl < o.minLeaf || nr < o.minLeaf) continue;
      const g = parent - impurity(ls, lq, nl, o.criterion) - impurity(totS - ls, totQ - lq, nr, o.criterion);
      if (g > best.gain) best = { gain: g, f, thr: (v + nv) / 2 };
    }
  }
  if (best.f < 0) return node;
  imp[best.f]! += best.gain;
  const L = idx.filter((i) => X[i]![best.f]! <= best.thr);
  const R = idx.filter((i) => X[i]![best.f]! > best.thr);
  node.feature = best.f;
  node.threshold = best.thr;
  node.left = buildTree(X, y, L, depth + 1, o, imp);
  node.right = buildTree(X, y, R, depth + 1, o, imp);
  return node;
}

function predictNode(n: Node, x: number[]): number {
  let cur = n;
  while (cur.left && cur.right) cur = x[cur.feature]! <= cur.threshold ? cur.left : cur.right;
  return cur.value;
}

/** Decision path for explainability: features and thresholds visited. */
export function decisionPath(root: Node, x: number[]): { feature: number; threshold: number; goesLeft: boolean }[] {
  const path: { feature: number; threshold: number; goesLeft: boolean }[] = [];
  let cur = root;
  while (cur.left && cur.right) {
    const left = x[cur.feature]! <= cur.threshold;
    path.push({ feature: cur.feature, threshold: cur.threshold, goesLeft: left });
    cur = left ? cur.left : cur.right;
  }
  return path;
}

const normalise = (imp: number[]) => {
  const s = imp.reduce((a, b) => a + b, 0);
  return s > 0 ? imp.map((v) => v / s) : imp;
};

export function fitTree(X: number[][], y: number[], p: Hyper, seed: number): TrainedModel & { root: Node } {
  const imp = new Array<number>(X[0]?.length ?? 0).fill(0);
  const root = buildTree(X, y, X.map((_, i) => i), 0, { maxDepth: p["maxDepth"] ?? 4, minLeaf: p["minLeaf"] ?? 20, criterion: "gini", mtry: null, rand: rng(seed) }, imp);
  return { type: "tree", params: p, predictProba: (x) => predictNode(root, x), importance: normalise(imp), coefficients: null, intercept: null, artifact: { root }, root };
}

export function fitForest(X: number[][], y: number[], p: Hyper, seed: number): TrainedModel {
  const r = rng(seed);
  const trees: Node[] = [];
  const k = X[0]?.length ?? 0;
  const imp = new Array<number>(k).fill(0);
  const nTrees = p["trees"] ?? 40;
  for (let t = 0; t < nTrees; t++) {
    const idx = Array.from({ length: X.length }, () => Math.floor(r() * X.length));
    trees.push(buildTree(X, y, idx, 0, { maxDepth: p["maxDepth"] ?? 5, minLeaf: p["minLeaf"] ?? 15, criterion: "gini", mtry: Math.max(1, Math.round(Math.sqrt(k))), rand: r }, imp));
  }
  return { type: "forest", params: p, predictProba: (x) => trees.reduce((s, tr) => s + predictNode(tr, x), 0) / trees.length, importance: normalise(imp), coefficients: null, intercept: null, artifact: { trees } };
}

/** Gradient boosting for log-loss: depth-limited regression trees on gradients with Newton leaf values. */
export function fitGbm(X: number[][], y: number[], p: Hyper, seed: number): TrainedModel {
  const r = rng(seed);
  const rounds = p["rounds"] ?? 60;
  const lr = p["lr"] ?? 0.1;
  const prior = Math.min(0.99, Math.max(0.01, y.reduce((a, b) => a + b, 0) / y.length));
  const f0 = Math.log(prior / (1 - prior));
  const F = new Array<number>(X.length).fill(f0);
  const trees: Node[] = [];
  const imp = new Array<number>(X[0]?.length ?? 0).fill(0);
  for (let m = 0; m < rounds; m++) {
    const pr = F.map(sigmoid);
    const g = y.map((yi, i) => yi - pr[i]!);
    const h = pr.map((q) => q * (1 - q));
    const tree = buildTree(X, g, X.map((_, i) => i), 0, { maxDepth: p["maxDepth"] ?? 2, minLeaf: p["minLeaf"] ?? 20, criterion: "mse", mtry: null, rand: r, hess: h }, imp);
    trees.push(tree);
    for (let i = 0; i < X.length; i++) F[i]! += lr * predictNode(tree, X[i]!);
  }
  return { type: "gbm", params: p, predictProba: (x) => sigmoid(f0 + lr * trees.reduce((s, tr) => s + predictNode(tr, x), 0)), importance: normalise(imp), coefficients: null, intercept: f0, artifact: { trees, f0, lr } };
}

export const MODEL_ADAPTERS: Record<ModelAdapter["type"], ModelAdapter> = {
  logistic: { type: "logistic", label: "Logistic regression", available: true, unavailableReason: null, grid: [{ l2: 0.001, lr: 0.1, iterations: 300 }, { l2: 0.01, lr: 0.1, iterations: 300 }, { l2: 0.1, lr: 0.1, iterations: 300 }], fit: (X, y, p) => fitLogistic(X, y, p) },
  tree: { type: "tree", label: "Decision tree (CART)", available: true, unavailableReason: null, grid: [{ maxDepth: 3, minLeaf: 30 }, { maxDepth: 4, minLeaf: 20 }, { maxDepth: 5, minLeaf: 20 }], fit: fitTree },
  forest: { type: "forest", label: "Random forest", available: true, unavailableReason: null, grid: [{ trees: 30, maxDepth: 4, minLeaf: 20 }, { trees: 30, maxDepth: 6, minLeaf: 15 }], fit: fitForest },
  gbm: { type: "gbm", label: "Gradient boosting", available: true, unavailableReason: null, grid: [{ rounds: 40, lr: 0.1, maxDepth: 2, minLeaf: 20 }, { rounds: 80, lr: 0.05, maxDepth: 3, minLeaf: 20 }], fit: fitGbm },
};

/** Rebuild a predictor from a stored artifact (registry → integration). Throws on a malformed artifact. */
export function rehydrate(type: ModelAdapter["type"], artifact: unknown): (x: number[]) => number {
  const a = artifact as Record<string, unknown>;
  if (type === "logistic") {
    const w = a["w"] as number[];
    const b = a["b"] as number;
    if (!Array.isArray(w) || typeof b !== "number") throw new Error("Corrupt logistic artifact");
    return (x) => sigmoid(b + x.reduce((s, v, j) => s + v * w[j]!, 0));
  }
  if (type === "tree") return (x) => predictNode(a["root"] as Node, x);
  if (type === "forest") {
    const trees = a["trees"] as Node[];
    if (!Array.isArray(trees) || !trees.length) throw new Error("Corrupt forest artifact");
    return (x) => trees.reduce((s, t) => s + predictNode(t, x), 0) / trees.length;
  }
  const trees = a["trees"] as Node[];
  const f0 = a["f0"] as number;
  const lr = a["lr"] as number;
  if (!Array.isArray(trees) || typeof f0 !== "number") throw new Error("Corrupt boosting artifact");
  return (x) => sigmoid(f0 + lr * trees.reduce((s, t) => s + predictNode(t, x), 0));
}
