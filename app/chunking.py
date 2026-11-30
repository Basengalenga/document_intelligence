"""Chunking of the parsed Markdown before embedding.

Rules (same for every token limit):
  1. Split the Markdown into sections by headings (#, ##, ...). The heading
     text is the first piece of its section.
  2. Inside a section, split into pieces: paragraphs, list items and table
     rows. Image lines and table separator rows (|---|) carry no text and are
     dropped.
  3. Split paragraphs and list items into sentences (pysbd, rule-based).
  4. A sentence that alone exceeds the limit is split at ; : , and, if still
     too long, at word boundaries (at token boundaries for a single huge word).
  5. Pack whole sentences greedily into chunks of at most `limit` tokens.
     A sentence that does not fit starts the next chunk; sentences that fit
     are never cut. Chunks never cross a section boundary at this step.
     With overlap > 0, the next chunk of the same section starts by repeating
     the last whole sentences of the previous one, up to `overlap` tokens
     (no overlap if the last sentence alone is longer than that).
  6. A chunk shorter than half the limit is merged with the next chunk if the
     next one is also short and both fit together. Merging chains while the
     result stays short. This is the only step that crosses sections.

Tokens are counted on the final joined text, excluding special tokens. When a
chunking serves several models, every chunk must fit all of them: its count
is the maximum over their tokenizers.
"""

import re
from functools import lru_cache

import pysbd
from transformers import AutoTokenizer

# Our U2T02 model (winner): its tokenizer truncates at 128 tokens.
MODEL_128 = "karimepachecog/simcse-sup-snli100k"
# The two 512-token models.
MODEL_E5 = "intfloat/multilingual-e5-base"
MODEL_GTE = "thenlper/gte-large"

HEADING = re.compile(r"^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$")
IMAGE = re.compile(r"^\s*!\[[^\]]*\]\(.*\)\s*$")
TABLE_SEPARATOR = re.compile(r"^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*(:?-{3,}:?)?\s*$")
LIST_ITEM = re.compile(r"^\s*([-*+•]|\d+[.)])\s+")
FENCE = re.compile(r"^\s*(```|~~~)")
WEAK_BREAK = re.compile(r"(?<=[;:,])\s+")


@lru_cache(maxsize=None)
def _tokenizer(model_name: str):
    return AutoTokenizer.from_pretrained(model_name)


@lru_cache(maxsize=None)
def _segmenter(language: str) -> pysbd.Segmenter:
    return pysbd.Segmenter(language=language, clean=False)


def _join(units: list[tuple[str, str]]) -> str:
    """Units are (separator_before, text); the first separator is dropped."""
    return "".join((sep if i else "") + text for i, (sep, text) in enumerate(units))


class _Chunker:
    def __init__(self, model_names: list[str], limit: int, overlap: int = 0, language: str = "en"):
        self.toks = [_tokenizer(m) for m in model_names]
        self.limit = limit
        self.short = limit // 2
        self.overlap = overlap
        self.seg = _segmenter(language)

    def n_tokens(self, text: str) -> int:
        # verbose=False: counting long texts is expected, skip the "longer than max" warning.
        return max(len(t(text, add_special_tokens=False, verbose=False)["input_ids"]) for t in self.toks)

    # ---- 1-2: sections and pieces -------------------------------------------

    def sections(self, markdown: str) -> list[dict]:
        """[{"heading": str | None, "pieces": [(text, kind)]}], kind: text|row."""
        sections = [{"heading": None, "pieces": []}]
        current: list[str] = []  # lines of the piece being built
        in_fence = False

        def flush():
            if current:
                sections[-1]["pieces"].append((" ".join(current), "text"))
                current.clear()

        for raw in markdown.splitlines():
            line = raw.strip()
            if FENCE.match(line):
                in_fence = not in_fence
                flush()
                continue
            heading = None if in_fence else HEADING.match(line)
            if heading:
                flush()
                title = (heading.group(2) or "").strip()
                sections.append({"heading": title or None, "pieces": []})
                if title:
                    sections[-1]["pieces"].append((title, "text"))
            elif not line:
                flush()
            elif IMAGE.match(line) or TABLE_SEPARATOR.match(line):
                flush()
            elif line.startswith("|"):
                flush()
                sections[-1]["pieces"].append((line, "row"))
            elif LIST_ITEM.match(raw):
                flush()
                current.append(line)
            else:
                current.append(line)  # wrapped line of the same paragraph/item
        flush()
        return [s for s in sections if s["pieces"]]

    # ---- 3-4: sentences, splitting the ones that do not fit -----------------

    def units(self, pieces: list[tuple[str, str]]) -> list[tuple[str, str]]:
        """Sentences as (separator_before, text): " " inside a piece, "\\n" between pieces."""
        out = []
        for text, kind in pieces:
            sentences = [text] if kind == "row" else self.seg.segment(text)
            first = True
            for sentence in sentences:
                sentence = sentence.strip()
                if not sentence:
                    continue
                for part in self.fit(sentence):
                    out.append(("\n" if first else " ", part))
                    first = False
        return out

    def fit(self, sentence: str) -> list[str]:
        if self.n_tokens(sentence) <= self.limit:
            return [sentence]
        parts = WEAK_BREAK.split(sentence)
        if len(parts) <= 1:
            parts = sentence.split()
        if len(parts) <= 1:
            return self.split_word(sentence)
        packed = [text for text, _ in self.pack([(" ", p) for p in parts])]
        return [p for text in packed for p in self.fit(text)]

    def split_word(self, word: str) -> list[str]:
        """Last resort: a single 'word' longer than the limit, cut at token offsets."""
        offsets = self.toks[0](word, add_special_tokens=False, return_offsets_mapping=True, verbose=False)["offset_mapping"]
        pieces, start = [], 0
        for i in range(self.limit, len(offsets), self.limit):
            end = offsets[i][0]
            pieces.append(word[start:end])
            start = end
        pieces.append(word[start:])
        # Re-tokenizing a slice (or another tokenizer) can shift counts: shrink until it fits.
        out = []
        for p in pieces:
            while self.n_tokens(p) > self.limit:
                cut = len(p) * self.limit // self.n_tokens(p)
                out.append(p[:cut])
                p = p[cut:]
            out.append(p)
        return [p for p in out if p]

    # ---- 5: greedy packing, optional sentence overlap -----------------------

    def tail(self, units: list[tuple[str, str]], budget: int) -> list[tuple[str, str]]:
        """Last whole units of a chunk that fit together in `budget` tokens."""
        taken: list[tuple[str, str]] = []
        for unit in reversed(units):
            if self.n_tokens(_join([unit] + taken)) > budget:
                break
            taken.insert(0, unit)
        return taken

    def pack(self, units: list[tuple[str, str]], overlap: int = 0) -> list[tuple[str, int]]:
        """[(chunk_text, overlap_chars)]: the first overlap_chars repeat the previous chunk."""
        chunks: list[tuple[str, int]] = []
        current: list[tuple[str, str]] = []
        current_overlap = 0
        for unit in units:
            if current and self.n_tokens(_join(current + [unit])) > self.limit:
                chunks.append((_join(current), current_overlap))
                repeated = self.tail(current, overlap) if overlap else []
                while repeated and self.n_tokens(_join(repeated + [unit])) > self.limit:
                    repeated = repeated[1:]
                current = repeated + [unit]
                current_overlap = len(_join(repeated))
            else:
                current.append(unit)
        if current:
            chunks.append((_join(current), current_overlap))
        return chunks

    # ---- 6: merge short neighbours ------------------------------------------

    def run(self, markdown: str) -> list[dict]:
        chunks = []
        for section in self.sections(markdown):
            heading = [section["heading"]] if section["heading"] else []
            for text, overlap_chars in self.pack(self.units(section["pieces"]), self.overlap):
                chunks.append({
                    "text": text,
                    "n_tokens": self.n_tokens(text),
                    "headings": list(heading),
                    "overlap_chars": overlap_chars,
                })

        merged: list[dict] = []
        for chunk in chunks:
            prev = merged[-1] if merged else None
            if prev and prev["n_tokens"] < self.short and chunk["n_tokens"] < self.short:
                # If the chunk repeats the end of prev, prev already holds that text.
                ov = chunk["overlap_chars"]
                text = prev["text"] + (chunk["text"][ov:] if ov else "\n" + chunk["text"])
                n = self.n_tokens(text)
                if n <= self.limit:
                    prev["text"], prev["n_tokens"] = text, n
                    prev["headings"] += [h for h in chunk["headings"] if h not in prev["headings"]]
                    continue
            merged.append(chunk)

        for position, chunk in enumerate(merged):
            chunk["position"] = position
        return merged


# Named "128" after SimCSE's window, but the chunk limit is 126 content tokens.
# The "128" name is kept (API value, table chunks_128) so nothing breaks; the
# interface labels this set as "126 tokens".
def chunking_128_tokens(markdown: str) -> list[dict]:
    """Chunks for the 128-token benchmark: our model, gte-large and E5 (English).

    Limit 126 = our model's 128-token window minus [CLS]/[SEP], counted with
    our tokenizer. gte-large shares that tokenizer; E5 (512) fits easily.
    No overlap.

    Returns [{"text", "n_tokens", "headings", "overlap_chars", "position"}].
    """
    return _Chunker([MODEL_128], limit=126).run(markdown)


def chunking_508_tokens(markdown: str) -> list[dict]:
    """Chunks for the 512-token benchmark: E5 and gte-large (English).

    Limit 508 = 512 minus E5's <s>/</s> (2) and its "passage: " prefix (2),
    checked with both tokenizers so both models get the same, untruncated
    chunks. Overlap: last whole sentences of the previous chunk, up to 50
    tokens (~2 average sentences of our corpus; 9 in 10 sentences fit).

    Returns [{"text", "n_tokens", "headings", "overlap_chars", "position"}];
    n_tokens is the larger of the two counts.
    """
    return _Chunker([MODEL_E5, MODEL_GTE], limit=508, overlap=50).run(markdown)
