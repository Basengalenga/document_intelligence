export interface Citation {
  document: string;
  chunk: number;
  /** Another chunk of the same document in the same bracket: show only its number. */
  compact?: boolean;
}

// The agent is asked to cite as [document_name, chunk N] (SYSTEM_PROMPT in
// app/agent.py), but sometimes groups several chunks in one bracket:
//   [doc, chunk 3, chunk 5]   [doc, chunks 3, 5]   [doc, chunks 3-5]
//   [doc, chunk 3 and 5]      [a.pdf, chunk 3; b.pdf, chunk 7]
// Any bracket that mentions "chunk N" (and isn't a Markdown link) is parsed.
export const BRACKET = /\[([^[\]\n]*\bchunks?\s+\d[^[\]\n]*)\](?!\()/gi;

/** Chunk numbers in "3", "3, 5", "3 and 5", "3-5" (ranges up to 20 chunks). */
function numbers(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(/(\d+)(?:\s*[-–]\s*(\d+))?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (b >= a && b - a <= 20) for (let n = a; n <= b; n++) out.push(n);
    else out.push(a);
  }
  return out;
}

export function parseCitations(inside: string): Citation[] | null {
  const cites: Citation[] = [];
  let doc: string | null = null;
  for (const raw of inside.split(/[;,]/)) {
    const part = raw.trim();
    if (!part) continue;
    const chunk = part.match(/^(?:and\s+|y\s+|&\s*)?chunks?\s+(.+)$/i);
    const bare = /^(?:(?:and|y|&)\s*)?\d+(?:\s*[-–]\s*\d+)?$/i.test(part);
    if (chunk || bare) {
      if (!doc) return null; // "chunk N" with no document before it
      const nums = numbers(chunk ? chunk[1] : part);
      if (nums.length === 0) return null;
      for (const n of nums) cites.push({ document: doc, chunk: n, compact: cites.some((c) => c.document === doc) });
    } else {
      doc = part;
    }
  }
  return cites.length ? cites : null;
}

