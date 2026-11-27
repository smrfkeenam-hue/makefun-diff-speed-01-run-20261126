// fast-diff: a faster drop-in for makefun-diff 1.0.0.
//
// The contract is make.fun's own patch of { old, new }: the same text,
// byte for byte, for every input — only faster. Three ideas carry the
// speed, and none of them changes an answer:
//
// 1. Lines become integers. A text is split once and every distinct
//    segment is numbered in a Map shared by both texts; a line's id is
//    (segment number << 1) | hasNewline, so two lines are equal exactly
//    when their ids are. The search then compares integers in typed
//    arrays instead of re-comparing ~40-character strings at every step.
//    The line strings themselves are only rebuilt for the few lines a
//    patch actually prints.
//
// 2. The search keeps no objects. Myers's greedy search is run on flat
//    Int32Array rows — one row per edit count d, holding the furthest
//    old-line count reached on every diagonal — instead of a linked list
//    of path objects with a component allocated at every step. The
//    forward pass only ever reads the previous row, and the rows are kept
//    so the winning path can be walked back afterwards.
//
// 3. The walk back recomputes each step's choice from the stored rows
//    with the same rule the forward pass used (the candidate further
//    into the old text; the deletion when both reach one point), so the
//    path it retraces is exactly the one the search found.
//
// The search itself is Myers's greedy search exactly as makefun-diff
// 1.0.0 states it: the common prefix kept, then the common suffix of
// what is left, then for d = 0, 1, 2, ... and each diagonal k = x - y
// from -d to d in steps of 2, the furthest point a path of d edits
// reaches on k is one old line past the (d-1)-point on k - 1 (a
// deletion) or one new line past the (d-1)-point on k + 1 (an
// insertion), whichever lies further into the old text, the deletion
// when both reach the same point; a move past the end of either text is
// no candidate, and no edge diagonal is pruned. From that point the
// path follows every line equal in both texts as far as it goes, and
// the first path to reach both ends is the edit script.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** A text's lines: every segment but the last is a line, and the last is one too unless it is empty. */
function lineCount(parts) {
  return parts.length - 1 + (parts[parts.length - 1] !== '' ? 1 : 0);
}

/**
 * The ids of one text's lines. `segIds` numbers every distinct segment
 * once and is shared by both texts; a line's id is its segment's number
 * shifted left one bit, with the low bit set when the line ends in "\n"
 * (every line but a bare last one does). Equal lines get equal ids.
 */
function lineIds(parts, n, segIds) {
  const ids = new Int32Array(n);
  const last = parts.length - 1;
  for (let i = 0; i < n; i++) {
    const seg = parts[i];
    let base = segIds.get(seg);
    if (base === undefined) {
      base = segIds.size;
      segIds.set(seg, base);
    }
    ids[i] = (base << 1) | (i < last ? 1 : 0);
  }
  return ids;
}

/**
 * Myers's greedy search on two id arrays (already trimmed of their
 * common prefix and suffix by the caller). Returns the edit script as
 * runs [{ kind, count }] in order, kind one of KEEP, DEL, INS.
 *
 * Each row d is an Int32Array of length 2d + 5 holding, for every
 * diagonal k from -d to d, the furthest old-line count reached after d
 * edits and the snake that follows them, at index k + d + 2. The two
 * slots at each end are sentinels holding -1: the diagonals just
 * outside the row, which the next row reads as its candidates and
 * finds dead. A slot of -1 inside the row means that diagonal reached
 * nothing at that d. Rows are kept whole so the winning path can be
 * walked back from the end.
 */
function myersRuns(a, b, n, m) {
  const rows = [];
  // d = 0: the snake from (0, 0), the first lines.
  const row0 = new Int32Array(5);
  row0[0] = -1;
  row0[1] = -1;
  row0[3] = -1;
  row0[4] = -1;
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  row0[2] = x;
  rows.push(row0);
  if (x === n && y === m) return [];

  let dFound = -1;
  let kFound = 0;
  outer: for (let d = 1; ; d++) {
    const prev = rows[d - 1];
    const cur = new Int32Array(2 * d + 5);
    cur[0] = -1;
    cur[1] = -1;
    cur[2 * d + 3] = -1;
    cur[2 * d + 4] = -1;
    rows.push(cur);
    for (let k = -d; k <= d; k += 2) {
      // The (d-1)-points on k - 1 and k + 1, read from the previous
      // row's slots k + d and k + d + 2 (its offset is d + 1, so those
      // are (k - 1) + (d + 1) and (k + 1) + (d + 1)). A sentinel -1
      // means the diagonal is out of range or reached nothing.
      const xm = prev[k + d];
      const xp = prev[k + d + 2];
      // A move past the end of either text is no candidate.
      const canDel = xm >= 0 && xm < n;
      const canIns = xp >= 0 && xp - k - 1 < m;
      if (!canDel && !canIns) {
        cur[k + d + 2] = -1;
        continue;
      }
      // The candidate further into the old text; the deletion when
      // both reach the same point (xm + 1 >= xp compares the old-line
      // counts the two steps would reach).
      let nx;
      if (canDel && (!canIns || xm + 1 >= xp)) nx = xm + 1;
      else nx = xp;
      let ny = nx - k;
      while (nx < n && ny < m && a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      cur[k + d + 2] = nx;
      if (nx === n && ny === m) {
        dFound = d;
        kFound = k;
        break outer;
      }
    }
  }

  // Walk the winning path back. At each step the choice is recomputed
  // from the stored rows with the same rule as the forward pass, so
  // the retraced path is the one the search found. Segments are
  // collected from the end backwards, then reversed.
  const segs = [];
  let d = dFound;
  let k = kFound;
  let xEnd = n;
  while (d > 0) {
    const prev = rows[d - 1];
    const xm = prev[k + d];
    const xp = prev[k + d + 2];
    const canDel = xm >= 0 && xm < n;
    const canIns = xp >= 0 && xp - k - 1 < m;
    const isDel = canDel && (!canIns || xm + 1 >= xp);
    const xStep = isDel ? xm + 1 : xp;
    const snake = xEnd - xStep;
    if (snake > 0) segs.push({ kind: KEEP, count: snake });
    if (isDel) {
      segs.push({ kind: DEL, count: 1 });
      xEnd = xm;
      k = k - 1;
    } else {
      segs.push({ kind: INS, count: 1 });
      xEnd = xp;
      k = k + 1;
    }
    d--;
  }
  // d = 0: the opening snake, from the first lines.
  const open = rows[0][2];
  if (open > 0) segs.push({ kind: KEEP, count: open });
  segs.reverse();
  // Merge runs of one kind that the walk split apart (two deletions in
  // a row, with no kept line between them, are one run).
  const runs = [];
  for (const s of segs) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === s.kind) last.count += s.count;
    else runs.push({ kind: s.kind, count: s.count });
  }
  return runs;
}

// ---------------------------------------------------------------- the patch

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** The line at index i of a split text, with its "\n" when it has one. */
function lineAt(parts, i) {
  return i < parts.length - 1 ? parts[i] + '\n' : parts[i];
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new, as makefun-diff 1.0.0 returns it. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('fast-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const n = lineCount(oldParts);
  const m = lineCount(newParts);
  const segIds = new Map();
  const ai = lineIds(oldParts, n, segIds);
  const bi = lineIds(newParts, m, segIds);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', lineAt(oldParts, at)));
      for (let i = 0; i < c.dels; i++) out.push(written('-', lineAt(oldParts, c.o + i)));
      for (let i = 0; i < c.ins; i++) out.push(written('+', lineAt(newParts, c.p + i)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', lineAt(oldParts, at)));
  }
  return out.join('');
}
