/**
 * Assigns each node a column so that edges point left to right where they
 * can. Edges that close a cycle are ignored, sources start at column 0 and
 * a node with successors moves right to sit just before the nearest of them,
 * so a short branch does not leave a gap.
 */
export function rankColumns(
  ids: readonly string[],
  edges: readonly (readonly [string, string])[],
): Map<string, number> {
  const known = new Set(ids);
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [from, to] of edges) {
    if (from !== to && known.has(from) && known.has(to)) out.get(from)!.push(to);
  }

  // Depth-first search in declaration order; an edge to a node still on the
  // stack closes a cycle and is dropped.
  const kept = new Map<string, string[]>(ids.map((id) => [id, []]));
  const state = new Map<string, "open" | "done">();
  const finished: string[] = [];
  const visit = (id: string): void => {
    state.set(id, "open");
    for (const next of out.get(id)!) {
      const seen = state.get(next);
      if (seen === "open") continue;
      kept.get(id)!.push(next);
      if (seen === undefined) visit(next);
    }
    state.set(id, "done");
    finished.push(id);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const topological = finished.reverse();

  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of topological) {
    for (const next of kept.get(id)!) rank.set(next, Math.max(rank.get(next)!, rank.get(id)! + 1));
  }
  const hasIncoming = new Set([...kept.values()].flat());
  for (const id of [...topological].reverse()) {
    const successors = kept.get(id)!;
    if (hasIncoming.has(id) || successors.length === 0) continue;
    const nearest = Math.min(...successors.map((next) => rank.get(next)!));
    rank.set(id, Math.max(rank.get(id)!, nearest - 1));
  }
  return rank;
}
