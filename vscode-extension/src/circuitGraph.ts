import { CommitClassification, CommitFileSummary } from './diffAnalyzer.ts';

export interface CircuitPrBadge {
  number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft: boolean;
  title: string;
}

export interface CircuitCommitInput {
  sha: string;
  shortSha: string;
  parents: string[];
  subject: string;
  author: string;
  relativeDate: string;
  refs: string[];
  isHead: boolean;
  files: CommitFileSummary[];
  classification: CommitClassification;
  pr?: CircuitPrBadge;
}

export interface CircuitEdge {
  fromRow: number;
  fromLane: number;
  toRow: number;
  toLane: number;
  color: string;
  isMerge: boolean;
}

export interface CircuitNode extends CircuitCommitInput {
  row: number;
  lane: number;
  color: string;
}

export interface CircuitGraphLayout {
  nodes: CircuitNode[];
  edges: CircuitEdge[];
  laneCount: number;
}

export const CIRCUIT_PALETTE = [
  '#479ef5', // Main trace — Fluent Blue
  '#3fb950', // Feature trace — PCB Green
  '#a371f7', // PR / Branch trace — Violet
  '#d29922', // Hotfix / Warning trace — Amber
  '#39c5cf', // Secondary trace — Cyan
  '#f78166', // Release / Accent trace — Coral
];

function colorForLane(lane: number): string {
  return CIRCUIT_PALETTE[lane % CIRCUIT_PALETTE.length];
}

/**
 * Computes a deterministic circuit-board lane layout for a topologically ordered list
 * of commits, assigning each commit a lane and generating orthogonal/chamfered edges.
 */
export function buildCircuitGraphLayout(commits: CircuitCommitInput[]): CircuitGraphLayout {
  const activeLanes: Array<string | null> = [];
  const rowBySha = new Map<string, number>();
  const nodes: CircuitNode[] = [];

  for (let row = 0; row < commits.length; row++) {
    rowBySha.set(commits[row].sha, row);
  }

  const findFreeLane = (): number => {
    const emptyIdx = activeLanes.findIndex((s) => s === null);
    if (emptyIdx >= 0) return emptyIdx;
    activeLanes.push(null);
    return activeLanes.length - 1;
  };

  let maxLane = 0;

  for (let row = 0; row < commits.length; row++) {
    const c = commits[row];
    let lane = activeLanes.indexOf(c.sha);
    if (lane === -1) {
      lane = findFreeLane();
    }
    if (lane > maxLane) maxLane = lane;

    // Clear duplicate lane pointers to this same commit (merge convergence)
    for (let i = 0; i < activeLanes.length; i++) {
      if (i !== lane && activeLanes[i] === c.sha) {
        activeLanes[i] = null;
      }
    }

    const firstParent = c.parents[0] || null;
    activeLanes[lane] = firstParent && rowBySha.has(firstParent) ? firstParent : null;

    // Reserve lanes for additional merge parents
    for (let p = 1; p < c.parents.length; p++) {
      const parentSha = c.parents[p];
      if (!rowBySha.has(parentSha)) continue;
      if (activeLanes.indexOf(parentSha) === -1) {
        const pLane = findFreeLane();
        activeLanes[pLane] = parentSha;
        if (pLane > maxLane) maxLane = pLane;
      }
    }

    nodes.push({
      ...c,
      row,
      lane,
      color: colorForLane(lane),
    });
  }

  const nodeBySha = new Map<string, CircuitNode>();
  for (const n of nodes) nodeBySha.set(n.sha, n);

  const edges: CircuitEdge[] = [];
  for (const n of nodes) {
    for (let p = 0; p < n.parents.length; p++) {
      const parent = nodeBySha.get(n.parents[p]);
      if (!parent) continue;
      edges.push({
        fromRow: n.row,
        fromLane: n.lane,
        toRow: parent.row,
        toLane: parent.lane,
        color: p === 0 ? n.color : parent.color,
        isMerge: p > 0 || n.lane !== parent.lane,
      });
    }
  }

  return {
    nodes,
    edges,
    laneCount: maxLane + 1,
  };
}

/**
 * Generates an SVG path string styled like a printed-circuit-board (PCB) trace
 * with crisp 45-degree chamfers instead of sloppy Bezier curves.
 */
export function buildCircuitTracePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  chamfer = 8
): string {
  if (x1 === x2) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  const step = Math.min(chamfer, Math.abs(dx), Math.max(4, Math.abs(dy) / 2));
  const sx = dx > 0 ? 1 : -1;
  const bendY = y1 + step;
  const midX = x2;
  if (Math.abs(dx) <= step) {
    return `M ${x1} ${y1} L ${x2} ${bendY} L ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} L ${x1 + sx * step} ${bendY} L ${midX} ${bendY} L ${x2} ${y2}`;
}
