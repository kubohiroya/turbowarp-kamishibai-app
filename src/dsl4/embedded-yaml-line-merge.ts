import {parseDocument} from 'yaml';
import {parseSourceSyntax} from '@kubohiroya/turbowarp-yaml-json/source-syntax';

/** Beyond this many differing lines the emitted source is used as it is. */
const maxLineEdits = 2000;
const squeeze = (line: string): string => line.replace(/\s+/gu, '');
const indentation = (line: string): string => /^[ \t]*/u.exec(line)![0];

/** Pairs of equal lines in order (Myers' shortest edit script), or undefined when too different. */
function matchLines(
  left: readonly string[],
  right: readonly string[],
): [number, number][] | undefined {
  const trace: Int32Array[] = [];
  const limit = Math.min(left.length + right.length, maxLineEdits);
  const offset = limit + 1;
  const furthest = new Int32Array(2 * limit + 3);
  const startOf = (row: Int32Array, d: number, k: number): number =>
    k === -d || (k !== d && row[offset + k - 1]! < row[offset + k + 1]!)
      ? row[offset + k + 1]!
      : row[offset + k - 1]! + 1;
  for (let d = 0; d <= limit; d++) {
    trace.push(furthest.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = startOf(furthest, d, k);
      while (x < left.length && x - k < right.length && left[x] === right[x - k]) x++;
      furthest[offset + k] = x;
      if (x < left.length || x - k < right.length) continue;
      const pairs: [number, number][] = [];
      let diagonal = k;
      for (let step = d; step >= 0; step--) {
        const start = step === 0 ? 0 : startOf(trace[step]!, step, diagonal);
        while (x > start) {
          x--;
          pairs.push([x, x - diagonal]);
        }
        if (step === 0) break;
        const row = trace[step]!;
        const down =
          diagonal === -step ||
          (diagonal !== step && row[offset + diagonal - 1]! < row[offset + diagonal + 1]!);
        diagonal += down ? 1 : -1;
        x = row[offset + diagonal]!;
      }
      return pairs.reverse();
    }
  }
  return undefined;
}

/** The unedited source as the YAML emitter writes it, with the owner's prefix and line ends. */
function emitUnedited(source: string): string {
  let text = parseDocument(source, {keepSourceTokens: true, uniqueKeys: true}).toString({
    lineWidth: 0,
  });
  if (source.startsWith('\ufeff') && !text.startsWith('\ufeff')) text = `\ufeff${text}`;
  if (source.includes('\r\n') && !source.replace(/\r\n/gu, '').includes('\n'))
    text = text.replace(/\n/gu, '\r\n');
  return text;
}

/**
 * Keep the author's own lines where an edit did not touch them.
 *
 * The emitter rewrites the whole document, so one edited value also changed the spacing of
 * unrelated lines (`[Dialogue]` became `[ Dialogue ]`). Emitting the unedited source as well tells
 * the edit apart from that reformatting: lines both emissions share come from the source, the
 * others from the edited emission. The merge is used only if it has the same values and comments.
 */
export function keepUntouchedSourceLines(source: string, edited: string): string {
  const own = source.split('\n');
  const base = emitUnedited(source).split('\n');
  const next = edited.split('\n');
  const reformatted = matchLines(base.map(squeeze), own.map(squeeze));
  const kept = matchLines(base, next);
  if (!reformatted || !kept) return edited;
  const ownLine = new Map(reformatted);
  const baseLine = new Map(kept.map(([from, to]) => [to, from]));
  const merged: string[] = [];
  let nextBase = 0;
  let lastOwn = -1;
  for (let index = 0; index < next.length;) {
    let end = index;
    while (end < next.length && !baseLine.has(end)) end++;
    const stop = end < next.length ? baseLine.get(end)! : base.length;
    // A replaced line keeps the indentation of the line it replaces.
    const replaced = end - index === stop - nextBase;
    for (let changed = index; changed < end; changed++) {
      const at = replaced ? ownLine.get(nextBase + changed - index) : undefined;
      const line = next[changed]!;
      merged.push(at === undefined ? line : indentation(own[at]!) + line.trimStart());
      if (at !== undefined) lastOwn = at;
    }
    if (end === next.length) break;
    const at = ownLine.get(stop);
    if (at === undefined) merged.push(next[end]!);
    else {
      // Blank lines the emitter dropped between two untouched neighbours stay.
      if (end === index)
        for (let gap = lastOwn + 1; gap < at; gap++) if (!own[gap]!.trim()) merged.push(own[gap]!);
      merged.push(own[at]!);
      lastOwn = at;
    }
    nextBase = stop + 1;
    index = end + 1;
  }
  const result = merged.join('\n');
  try {
    const tree = (text: string) => JSON.stringify(parseSourceSyntax(text, {format: 'yaml'}).tree);
    return tree(result) === tree(edited) ? result : edited;
  } catch {
    return edited;
  }
}
