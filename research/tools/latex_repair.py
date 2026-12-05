"""Repair reconstructed LaTeX so KaTeX can parse it.

The MathJax -> LaTeX reconstruction occasionally emits markup that is valid
*visually* but not valid LaTeX.  The failures fall into a handful of shapes:

  * ``{}_{}_{}_{}_``            - empty script groups left behind by the SVG walk
  * ``x{}^{2}``                 - the same, seen after a base
  * ``X^{a}^{b}``               - two scripts of the same kind on one base
  * ``x_{a_{b}}``               - a nested script
  * ``\\equiv U+0338 0``        - the "not equal" overlay as a combining char
  * ``_{50%}``                 - a bare ``%``, which LaTeX reads as a comment
  * ``\\text{\\mu _{}0}``      - a math command inside ``\\text``
  * HTML leftovers inside a formula
  * unbalanced braces

``repair_latex`` rewrites these into forms KaTeX accepts.  It is deliberately
conservative: every change keeps the meaning, and anything it cannot repair is
left alone (the renderer then falls back to a simplified form).
"""
import re

# a script group with nothing in it
_EMPTY_SCRIPT = re.compile(r"[_^]\{\}")

# "not equal" overlays: the combining solidus U+0338, and the precomposed ones
_OVERLAY = "\u0338"
_NOT_RELATIONS = (
    "\u2261\u2286\u2282\u2270\u2271\u2248\u2264\u2265\u2266\u2276\u2277"
    "\u22C5\u2219\u2217\u2229\u22C6\u2243\u2242\u2260\u2288\u2287\u22CD"
)
_RELATION_CMD = r"\\[a-zA-Z]+"

_TEXT = re.compile(r"\\text\s*\{")


def _balanced_group(s, start):
    """Return (content, end_index) for the {...} group beginning at s[start] == '{'."""
    depth = 0
    i = start
    while i < len(s):
        c = s[i]
        if c == "\\":
            i += 2
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return s[start + 1:i], i + 1
        i += 1
    return s[start + 1:], len(s)


def _balance_braces(s):
    depth = 0
    out = []
    i = 0
    while i < len(s):
        c = s[i]
        if c == "\\":
            out.append(s[i:i + 2])
            i += 2
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth < 0:
                i += 1
                continue
        out.append(c)
        i += 1
    if depth > 0:
        out.append("}" * depth)
    return "".join(out)


def _split_double_scripts(s):
    """``X^{a}^{b}`` -> ``X^{a}\\,{}^{b}`` so KaTeX stops seeing one base twice.

    A subscript followed by a superscript (``X_{1}^{2}``) is perfectly legal
    and is left alone.
    """
    out = []
    last_kind = None
    i = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            out.append(s[i:i + 2])
            i += 2
            continue
        if c in "_^":
            kind = c
            j = i + 1
            while j < n and s[j] == " ":
                j += 1
            if j < n and s[j] == "{":
                content, end = _balanced_group(s, j)
                if last_kind == kind:
                    out.append("\\,")
                out.append(s[i:end])
                last_kind = kind
                i = end
                continue
        out.append(c)
        i += 1
    return "".join(out)


def _unwrap_text_with_math(s):
    """``\\text{\\mu x}`` -> ``{\\mu x}`` (a math command cannot live in text)."""
    while True:
        m = _TEXT.search(s)
        if not m:
            return s
        brace = s.index("{", m.end() - 1)
        content, end = _balanced_group(s, brace)
        if "\\" not in content:
            return s
        s = s[:m.start()] + "{" + content + "}" + s[end:]


def _strip_dangling_scripts(s):
    """Remove a ``_`` or ``^`` that is not followed by a group."""
    out = []
    i = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            out.append(s[i:i + 2])
            i += 2
            continue
        if c in "_^":
            j = i + 1
            while j < n and s[j] == " ":
                j += 1
            if j >= n or s[j] != "{":
                i += 1
                continue
        out.append(c)
        i += 1
    return "".join(out)


def _flatten_nested_scripts(s):
    """``x_{a_{b}}`` -> ``x_{ab}`` - a nested script is not valid LaTeX."""
    out = []
    i = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            out.append(s[i:i + 2])
            i += 2
            continue
        if c in "_^":
            j = i + 1
            while j < n and s[j] == " ":
                j += 1
            if j < n and s[j] == "{":
                content, end = _balanced_group(s, j)
                inner = _flatten_nested_scripts(content)
                inner = re.sub(r"[_^]\{([^{}]*)\}", r"\1", inner)
                out.append(s[i:j + 1] + inner + "}")
                i = end
                continue
        out.append(c)
        i += 1
    return "".join(out)


def _strip_html(s):
    """Formulas sometimes carry HTML leftovers; KaTeX cannot read them.

    Only real tags are removed, so an inequality such as ``x < 5 > 3`` survives.
    """
    if "<" in s or "&" in s:
        s = re.sub(r"</?[a-zA-Z][a-zA-Z0-9]*(?:\s[^>]*)?/?>", "", s)
        s = s.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
        s = s.replace("&nbsp;", " ")
    # a bare & is a column separator in LaTeX - escape it
    s = re.sub(r"(?<!\\)&", r"\\&", s)
    return s


def _fix_primes(s):
    """``f'(x)`` -> ``f^{\\prime}(x)`` so a second prime is not a double script."""
    s = re.sub(r"(?<=[A-Za-z0-9}\)])''", r"^{\\prime\\prime}", s)
    s = re.sub(r"(?<=[A-Za-z0-9}\)])'", r"^{\\prime}", s)
    # a second prime that follows the first (possibly with a space between)
    s = re.sub(r"\^\{\\prime\}(\s*)'", r"^{\\prime\\prime}\1", s)
    return s


def repair_latex(s):
    if not s:
        return s

    # 1. balance the braces first, so later steps see valid groups
    s = _balance_braces(s)

    # 2. empty script groups carry no meaning
    s = _EMPTY_SCRIPT.sub("", s)

    # 3. a script marker with nothing after it
    s = _strip_dangling_scripts(s)

    # 4. a script inside a script
    s = _flatten_nested_scripts(s)

    # 5. two scripts of the same kind on one base
    s = _split_double_scripts(s)

    # 6. the "not" overlay -> \not
    s = re.sub(r"(" + _RELATION_CMD + r"|[" + _NOT_RELATIONS + r"])\s*" + _OVERLAY,
               r"\\not \1", s)
    s = s.replace(_OVERLAY, "\\not ")

    # 7. a bare % is a comment in LaTeX - escape it
    s = re.sub(r"(?<!\\)%", r"\\%", s)

    # 8. math inside \text
    s = _unwrap_text_with_math(s)

    # 9. an empty radical still has to be a valid group
    s = s.replace("\\sqrt{}", "\\sqrt{\\,}")

    # 10. HTML leftovers
    s = _strip_html(s)

    # 11. primes
    s = _fix_primes(s)

    # 12. balance again, in case a step changed the depth
    s = _balance_braces(s)

    return s


FORMULA = re.compile(r"\$([^$]+)\$")


def repair_html(html):
    """Apply repair_latex to every $...$ span of an HTML string."""
    if not html or "$" not in html:
        return html
    return FORMULA.sub(lambda m: "$" + repair_latex(m.group(1)) + "$", html)
