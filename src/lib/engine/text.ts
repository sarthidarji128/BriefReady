// Text utilities that preserve character offsets into the original request.

export interface Segment {
  text: string;
  start: number;
  end: number;
}

function trimSegment(source: string, start: number, end: number): Segment | null {
  while (start < end && /[\s"'“”‘’(\-–—•*]/.test(source[start])) start++;
  while (end > start && /[\s"'“”‘’)\-–—•*]/.test(source[end - 1])) end--;
  if (end <= start) return null;
  return { text: source.slice(start, end), start, end };
}

/** Split into sentences (keeps offsets). Line breaks also end a sentence. */
export function sentences(source: string): Segment[] {
  const out: Segment[] = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const atEnd = i + 1 === source.length;
    const isBreak = ch === "\n" || (/[.!?]/.test(ch) && (atEnd || /\s/.test(source[i + 1])));
    if (!isBreak) continue;
    if (ch === "." && !atEnd) {
      // "Rs. 40,000", "e.g. a blog": an abbreviation followed by a lowercase
      // letter or digit does not end the sentence.
      const before = source.slice(Math.max(0, i - 6), i);
      const next = source.slice(i + 1).match(/\S/)?.[0] ?? "";
      if (/(?:^|[^\p{L}])(e\.g|i\.e|rs|approx|etc|vs|mr|ms|dr|no)$/iu.test(before) && /[\p{Ll}\d₹$]/u.test(next)) continue;
    }
    const seg = trimSegment(source, start, i + 1);
    if (seg) out.push(seg);
    start = i + 1;
  }
  const tail = trimSegment(source, start, source.length);
  if (tail) out.push(tail);
  return out;
}

/** Split a sentence into clauses on commas, semicolons, colons and "and"/"but". */
export function clauses(source: string, sentence: Segment): Segment[] {
  const out: Segment[] = [];
  const re = /,|;|:|\band\b|\bbut\b|\bplus\b|\balso\b/gi;
  let last = sentence.start;
  const body = source.slice(sentence.start, sentence.end);
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    // Keep thousands separators ("40,000") inside one clause.
    if (m[0] === "," && /\d/.test(body[m.index - 1] ?? "") && /\d/.test(body[m.index + 1] ?? "")) continue;
    const seg = trimSegment(source, last, sentence.start + m.index);
    if (seg) out.push(seg);
    last = sentence.start + m.index + m[0].length;
  }
  const tail = trimSegment(source, last, sentence.end);
  if (tail) out.push(tail);
  // Drop trailing sentence punctuation from the final clause.
  return out.map((c) => {
    let end = c.end;
    while (end > c.start && /[.!?]/.test(source[end - 1])) end--;
    return { text: source.slice(c.start, end), start: c.start, end };
  });
}

export function segmentAt(segs: Segment[], index: number): Segment | undefined {
  return segs.find((s) => index >= s.start && index < s.end);
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

export function truncate(s: string, n: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > n ? clean.slice(0, n - 1).trimEnd() + "…" : clean;
}
