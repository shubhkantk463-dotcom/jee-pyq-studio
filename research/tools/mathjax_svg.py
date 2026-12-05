"""
MathJax v3 SVG  ->  LaTeX converter.

The corpus stores formulas as *rendered* MathJax SVG (no TeX source is kept),
so LaTeX is reconstructed from the SVG structure:

  <use href="#MJX-TEX-N-2212"/>   -> U+2212  (upright variant)
  <use href="#MJX-TEX-I-1D43E"/>  -> U+1D43E (italic variant)
  <use href="#MJX-TEX-B-1D41A"/>  -> U+1D41A (bold variant)
  <text ...>literal</text>       -> \\text{...}
  transform="scale(0.707)"       -> script level (super/subscript)
  transform="translate(x, y)"    -> vertical offset (y>0 = higher, because the
                                    whole drawing sits under scale(1,-1))
  <rect .../>                    -> fraction bar / radical overline

Fractions: MathJax emits the numerator group, the denominator group and then
the bar `<rect>` as siblings. The group with the higher y-offset is the
numerator. Radicals: a U+221A glyph followed by a group and an overline rect.
"""
import os
import re
import json
import html as _html
from html.parser import HTMLParser

# ------------------------------------------------------------------ symbols

_UNI2TEX = {
    "\u2212": "-", "\u00d7": r"\times", "\u00f7": r"\div", "\u00b1": r"\pm",
    "\u2213": r"\mp", "\u2264": r"\leq", "\u2265": r"\geq", "\u2260": r"\neq",
    "\u2248": r"\approx", "\u2261": r"\equiv", "\u223c": r"\sim",
    "\u221d": r"\propto", "\u221e": r"\infty", "\u2192": r"\to",
    "\u2190": r"\leftarrow", "\u21d2": r"\Rightarrow", "\u21d0": r"\Leftarrow",
    "\u2194": r"\leftrightarrow", "\u2208": r"\in", "\u2209": r"\notin",
    "\u2282": r"\subset", "\u2286": r"\subseteq", "\u222a": r"\cup",
    "\u2229": r"\cap", "\u2205": r"\emptyset", "\u2200": r"\forall",
    "\u2203": r"\exists", "\u2227": r"\wedge", "\u2228": r"\vee",
    "\u00ac": r"\neg", "\u2234": r"\therefore", "\u2235": r"\because",
    "\u2202": r"\partial", "\u2207": r"\nabla", "\u2211": r"\sum",
    "\u220f": r"\prod", "\u222b": r"\int", "\u222c": r"\iint",
    "\u222e": r"\oint", "\u221a": r"\sqrt", "\u2220": r"\angle",
    "\u00b0": r"^{\circ}", "\u03c0": r"\pi", "\u03b1": r"\alpha",
    "\u03b2": r"\beta", "\u03b3": r"\gamma", "\u03b4": r"\delta",
    "\u03b5": r"\epsilon", "\u03b6": r"\zeta", "\u03b7": r"\eta",
    "\u03b8": r"\theta", "\u03b9": r"\iota", "\u03ba": r"\kappa",
    "\u03bb": r"\lambda", "\u03bc": r"\mu", "\u03bd": r"\nu",
    "\u03be": r"\xi", "\u03c1": r"\rho", "\u03c3": r"\sigma",
    "\u03c4": r"\tau", "\u03c5": r"\upsilon", "\u03c6": r"\phi",
    "\u03c7": r"\chi", "\u03c8": r"\psi", "\u03c9": r"\omega",
    "\u0393": r"\Gamma", "\u0394": r"\Delta", "\u0398": r"\Theta",
    "\u039b": r"\Lambda", "\u039e": r"\Xi", "\u03a0": r"\Pi",
    "\u03a3": r"\Sigma", "\u03a6": r"\Phi", "\u03a8": r"\Psi",
    "\u03a9": r"\Omega", "\u210f": r"\hbar", "\u2113": r"\ell",
    "\u211d": r"\mathbb{R}", "\u2115": r"\mathbb{N}", "\u2124": r"\mathbb{Z}",
    "\u211a": r"\mathbb{Q}", "\u2102": r"\mathbb{C}",
    "\u2032": "'", "\u2033": "''", "\u2026": r"\dots", "\u22c5": r"\cdot",
    "\u2217": r"\ast", "\u2245": r"\cong", "\u2308": r"\lceil",
    "\u2309": r"\rfloor", "\u27e8": r"\langle", "\u27e9": r"\rangle",
    "\u2135": r"\aleph", "\u03f5": r"\epsilon", "\u03d5": r"\phi",
    "\u00b7": r"\cdot", "\u2022": r"\cdot", "\u226b": r"\gg",
    "\u226a": r"\ll", "\u00b1": r"\pm", "\u2225": r"\parallel",
    "\u2a00": r"\odot", "\u2a01": r"\oplus", "\u2299": r"\odot",
    "\u2297": r"\otimes", "\u2295": r"\oplus", "\u2a02": r"\ominus",
    "\u2261": r"\equiv", "\u224d": r"\asymp", "\u2250": r"\approx",
    "\u2261 ": r"\equiv", "\u2044": r"\/", "\u2215": r"\setminus",
    "\u2223": r"\mid", "\u2225": r"\parallel", "\u2220": r"\angle",
    "\u00ac": r"\neg", "\u2030": r"\permil", "\u00b7": r"\cdot",
    "\u2145": r"\mathbb{D}", "\u2146": r"\mathbb{d}", "\u2102": r"\mathbb{C}",
}

_VARIANT_CMD = {"B": r"\mathbf", "BI": r"\boldsymbol", "C": r"\mathcal"}

_USE_RE = re.compile(r'MJX-TEX-([A-Z]*)-([0-9A-Fa-f]+)')

try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "math_alnum.json"),
              encoding="utf-8") as _f:
        _ALNUM = {int(k): v for k, v in json.load(_f).items()}
except Exception:
    _ALNUM = {}
_SCALE_RE = re.compile(r"scale\(\s*([0-9.]+)")
_TRANSLATE_RE = re.compile(r"translate\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*\)")
_SVG_RE = re.compile(r"<svg\b.*?</svg>", re.S)

_SQRT = "\u221a"


# --------------------------------------------------------------- SVG parsing

class _Node:
    __slots__ = ("tag", "attrs", "children", "text", "parent")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.children = []
        self.text = ""
        self.parent = parent


class _SvgParser(HTMLParser):
    VOID = {"use", "br", "hr", "img", "meta", "link", "input", "path", "rect"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _Node("root")
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = _Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)
        if tag not in self.VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        node = _Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].text += data


def _parse_svg(svg):
    p = _SvgParser()
    try:
        p.feed(svg)
    except Exception:
        pass
    return p.root


# ---------------------------------------------------------------- rendering

def _math_alnum(ch):
    """Map Mathematical Alphanumeric Symbols back to base chars + LaTeX command.

    KaTeX has no metrics for U+1D400..U+1D7FF, so they render as fallback
    text. Rewriting them to \\mathit{...} / \\mathrm{...} / \\alpha etc. makes
    them render properly.
    """
    cp = ord(ch)
    if not (0x1D400 <= cp <= 0x1D7FF):
        return None
    greek_cap = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"
    greek_small = "αβγδεζηθικλμνξοπρςστυφχψω"
    if 0x1D434 <= cp <= 0x1D467:            # italic capital A-Z
        return "\\mathit{%s}" % chr(ord("A") + cp - 0x1D434)
    if 0x1D49C <= cp <= 0x1D4CF:            # italic small a-z
        return "\\mathit{%s}" % chr(ord("a") + cp - 0x1D49C)
    if 0x1D400 <= cp <= 0x1D433:            # bold capital A-Z
        return "\\mathbf{%s}" % chr(ord("A") + cp - 0x1D400)
    if 0x1D468 <= cp <= 0x1D49B:            # bold small a-z
        return "\\mathbf{%s}" % chr(ord("a") + cp - 0x1D468)
    if 0x1D504 <= cp <= 0x1D537:            # bold script A-Z
        return "\\mathcal{%s}" % chr(ord("A") + cp - 0x1D504)
    if 0x1D538 <= cp <= 0x1D56B:            # italic Greek capital
        return "\\mathit{%s}" % greek_cap[cp - 0x1D538]
    if 0x1D56C <= cp <= 0x1D5A5:            # bold Greek capital
        return "\\mathbf{%s}" % greek_cap[cp - 0x1D56C]
    if 0x1D5A6 <= cp <= 0x1D5DF:            # bold italic Greek capital
        return "\\boldsymbol{%s}" % greek_cap[cp - 0x1D5A6]
    if 0x1D5E0 <= cp <= 0x1D5FF:            # italic Greek small
        return "\\mathit{%s}" % greek_small[cp - 0x1D5E0]
    if 0x1D600 <= cp <= 0x1D639:            # bold Greek small
        return "\\mathbf{%s}" % greek_small[cp - 0x1D600]
    if 0x1D6A8 <= cp <= 0x1D6E1:            # italic Greek small (math-italic)
        return "\\mathit{%s}" % greek_small[cp - 0x1D6A8]
    if 0x1D7CE <= cp <= 0x1D7FF:            # bold digits
        return "\\mathbf{%s}" % chr(ord("0") + cp - 0x1D7CE)
    return None


def _glyph(variant, cp):
    try:
        ch = chr(int(cp, 16))
    except (ValueError, OverflowError):
        return ""
    if not ch:
        return ""
    mapped = _ALNUM.get(ord(ch))
    if mapped:
        return mapped
    mapped = _math_alnum(ch)
    if mapped:
        return mapped
    if variant == "N":
        if ch in _UNI2TEX:
            return _UNI2TEX[ch] + " "
        return ch
    if variant == "I":
        return "\\mathit{%s}" % ch
    if variant in _VARIANT_CMD:
        return "%s{%s}" % (_VARIANT_CMD[variant], ch)
    return ch


def _children_segs(node, parent_scale, parent_dy):
    """Flatten a node's children into segments: {tex, y, kind}."""
    segs = []
    for child in node.children:
        tag = child.tag
        if tag == "use":
            m = _USE_RE.search(child.attrs.get("href", "") or "")
            if m:
                g = _glyph(m.group(1), m.group(2))
                if g:
                    segs.append({"tex": g, "y": None, "kind": "inline"})
            continue
        if tag == "text":
            t = (child.text or "").strip()
            if t:
                segs.append({"tex": "\\text{%s}" % t, "y": None, "kind": "inline"})
            continue
        if tag == "rect":
            segs.append({"tex": "", "y": None, "kind": "bar"})
            continue
        if tag == "path":
            continue
        if tag == "g":
            tf = child.attrs.get("transform", "") or ""
            sm = _SCALE_RE.search(tf)
            trm = _TRANSLATE_RE.search(tf)
            scale = float(sm.group(1)) if sm else parent_scale
            dy = float(trm.group(2)) if trm else parent_dy
            sub = _children_segs(child, scale, dy)
            if sm and scale < 0.99 and scale > 0.25:
                body = _assemble(sub)
                if not body:
                    continue
                kind = "^" if (dy - parent_dy) > 0 else "_"
                segs.append({"tex": "%s{%s}" % (kind, body), "y": dy, "kind": "script"})
            else:
                for s in sub:
                    if s["y"] is None:
                        s["y"] = 0.0
                    s["y"] += dy - parent_dy
                    segs.append(s)
            continue
        sub = _children_segs(child, parent_scale, parent_dy)
        segs.extend(sub)
    return segs


def _assemble(segs):
    """Turn segments into LaTeX, resolving fractions and radicals."""
    out = []          # list of segment dicts
    i = 0
    n = len(segs)
    while i < n:
        s = segs[i]
        if s["kind"] == "bar":
            # fraction: the two preceding groups are numerator & denominator
            picked = []
            while out and len(picked) < 2:
                cand = out.pop()
                if cand.get("tex"):
                    picked.insert(0, cand)
            num = den = ""
            if len(picked) == 2:
                a, b = picked
                if (a.get("y") or 0) >= (b.get("y") or 0):
                    num, den = a["tex"], b["tex"]
                else:
                    num, den = b["tex"], a["tex"]
            elif len(picked) == 1:
                num, den = "", picked[0]["tex"]
            if num or den:
                out.append({"tex": "\\frac{%s}{%s}" % (num.strip(), den.strip()),
                            "y": 0.0, "kind": "inline"})
            i += 1
            continue
        if s["kind"] == "inline" and s["tex"] == _SQRT:
            # radical: the following group is the radicand
            if i + 1 < n and segs[i + 1]["kind"] in ("inline", "script"):
                rad = segs[i + 1]["tex"]
                out.append({"tex": "\\sqrt{%s}" % rad.strip(), "y": 0.0, "kind": "inline"})
                i += 2
                continue
        out.append(s)
        i += 1
    return "".join(x["tex"] for x in out)


# --------------------------------------------------------------- post-process

_FUNCS = ["arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "sin", "cos",
          "tan", "cot", "sec", "csc", "log", "ln", "exp", "lim", "max", "min",
          "det", "gcd", "deg", "dim", "mod"]


_KNOWN_CMDS = set()
for _v in _UNI2TEX.values():
    _KNOWN_CMDS.add(_v.lstrip("\\"))
_KNOWN_CMDS |= {
    "mathit", "mathrm", "mathbf", "mathcal", "boldsymbol", "text", "sqrt",
    "frac", "phantom", "wedge", "cdots", "ldots", "dots", "hat", "bar",
    "leftarrow", "Rightarrow", "Longrightarrow", "int", "sum", "prod", "lim",
    "infty", "partial", "nabla", "cdot", "times", "div", "pm", "mp", "leq",
    "geq", "neq", "approx", "equiv", "sim", "propto", "circ", "degree",
}
_KNOWN_CMDS |= set(_FUNCS)


def _wrap_letter_runs(t):
    """Multi-letter runs -> \\mathrm{...} (or a function command).

    Brace-aware and command-aware: never touches text inside {...} and never
    splits a command name such as \\mathit.
    """
    out = []
    i = 0
    n = len(t)
    depth = 0
    while i < n:
        ch = t[i]
        if ch == "\\":
            out.append(ch)
            i += 1
            if i < n and t[i] == "{":
                # copy the whole balanced group verbatim
                level = 0
                start = i
                while i < n:
                    if t[i] == "{":
                        level += 1
                    elif t[i] == "}":
                        level -= 1
                        if level == 0:
                            i += 1
                            break
                    i += 1
                out.append(t[start:i])
                continue
            # a letter command name
            j = i
            while j < n and t[j].isalpha():
                j += 1
            out.append(t[i:j])
            i = j
            continue
        if ch == "{":
            depth += 1
            out.append(ch)
            i += 1
            continue
        if ch == "}":
            depth = max(0, depth - 1)
            out.append(ch)
            i += 1
            continue
        if depth == 0 and ch.isalpha() and ch.isascii():
            j = i
            while j < n and t[j].isalpha() and t[j].isascii():
                j += 1
            run = t[i:j]
            if len(run) == 1:
                out.append(run)
                i = j
                continue
            matched = next((f for f in _FUNCS if run == f), None)
            out.append("\\" + matched + " " if matched else "\\mathrm{%s}" % run)
            i = j
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def _repair(t):
    """Make the reconstructed LaTeX safe for KaTeX (depth-aware)."""
    # 1. literal caret / underscore glyphs that should have been script markers
    t = re.sub(r"\\(?:mathit|mathrm|mathbf|mathcal|boldsymbol|text)\{\^\}(?=\s*[\^_])", "", t)
    t = re.sub(r"\\(?:mathit|mathrm|mathbf|mathcal|boldsymbol|text)\{_\}(?=\s*[\^_])", "", t)
    t = re.sub(r"\\(?:mathit|mathrm|mathbf|mathcal|boldsymbol|text)\{\^\}", r"\\wedge", t)
    t = re.sub(r"\\(?:mathit|mathrm|mathbf|mathcal|boldsymbol|text)\{_\}", r"\\_", t)

    # 2. radical with no radicand
    t = re.sub(r"\\sqrt(?!\s*\{)", r"\\sqrt{}", t)

    # 3. repeated script on the same base -> merge into one group
    for _ in range(3):
        grp = r"\{(?:[^{}]|\{[^{}]*\})*\}"
        t = re.sub(r"(?<=[\^_])(" + grp + r")_(" + grp + r")",
                   lambda m: "{" + m.group(1)[1:-1] + "_{" + m.group(2)[1:-1] + "}}", t)
        t = re.sub(r"(?<=[\^_])(" + grp + r")\^(" + grp + r")",
                   lambda m: "{" + m.group(1)[1:-1] + "^{" + m.group(2)[1:-1] + "}}", t)

    # 3b. alignment ampersands from matrix rendering
    t = t.replace("&", "\\, ")

    # 3c. a script marker must be followed by a group
    t = re.sub(r"(?<![\^_])([\^_])(?!\s*\{)", r"\1{}", t)

    # 4. every top-level script needs a base
    out = []
    i = 0
    depth = 0
    last = ""
    n = len(t)
    while i < n:
        ch = t[i]
        if ch == "{":
            depth += 1
            out.append(ch)
            last = "{"
            i += 1
            continue
        if ch == "}":
            depth = max(0, depth - 1)
            out.append(ch)
            last = "}"
            i += 1
            continue
        if ch in "^_":
            has_base = bool(last) and (last.isalnum() or last in ")}]" or last == "\\")
            if not has_base:
                out.append("{}")
            out.append(ch)
            i += 1
            while i < n and t[i] == " ":
                i += 1
            last = ch
            continue
        out.append(ch)
        if not ch.isspace():
            last = ch
        i += 1
    out_s = "".join(out)
    if out_s.count("{") > out_s.count("}"):
        out_s += "}" * (out_s.count("{") - out_s.count("}"))
    elif out_s.count("}") > out_s.count("{"):
        out_s = "{" * (out_s.count("}") - out_s.count("{")) + out_s
    return out_s


def _postprocess(t):
    t = re.sub(r"\\mathrm\{([^{}]*)\}\\mathrm\{([^{}]*)\}", r"\\mathrm{\1\2}", t)
    t = re.sub(r"\\mathrm\{([^{}]*)\}\\mathrm\{([^{}]*)\}", r"\\mathrm{\1\2}", t)
    t = _wrap_letter_runs(t)
    t = re.sub(r"[\u2061\u2062\u2063\u2064\u200b\u200c\u200d\ufeff]", "", t)
    t = re.sub(r"[ \t]+", " ", t).strip()
    t = re.sub(r"\(\s+", "(", t)
    t = re.sub(r"\s+\)", ")", t)
    t = re.sub(r"\{\s+", "{", t)
    t = re.sub(r"\s+\}", "}", t)
    t = _repair(t)
    return t


from latex_repair import repair_latex  # noqa: E402


def svg_to_latex(svg):
    root = _parse_svg(svg)
    segs = _children_segs(root, 1.0, 0.0)
    return _postprocess(_assemble(segs))


_MJX_RE = re.compile(r"<mjx-container\b.*?</mjx-container>", re.S)

# The same formula appears in hundreds of questions, so memoising the SVG ->
# LaTeX conversion makes a full bank rebuild several times faster.
_SVG_CACHE: dict = {}


def convert_html(html_text):
    """Replace every MathJax <mjx-container> block in an HTML string with $latex$."""
    if not html_text or "<mjx-container" not in html_text:
        return html_text

    def repl(m):
        whole = m.group(0)
        hit = _SVG_CACHE.get(whole)
        if hit is not None:
            return hit
        sm = _SVG_RE.search(whole)
        if not sm:
            out = ""
        else:
            latex = svg_to_latex(sm.group(0))
            if latex:
                latex = repair_latex(latex)
            out = "$" + latex + "$" if latex else ""
        if len(_SVG_CACHE) < 200000:
            _SVG_CACHE[whole] = out
        return out

    return _MJX_RE.sub(repl, html_text)


if __name__ == "__main__":
    import sys, json
    sys.path.insert(0, "/workspace/research/tools")
    from devalue import load
    n2 = load("/workspace/research/raw/q_data.json")[2]
    for q in n2["questions"][:1]:
        en = q["question"]["en"]
        print("EXPL:", convert_html(en["explanation"])[:900])
