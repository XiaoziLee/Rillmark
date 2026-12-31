"""Regenerate the inline fraction box measurements without changing fixtures."""
import json
from pathlib import Path
import re
import subprocess
import tempfile

TESTS = Path(__file__).resolve().parents[1]
SUITES = (
    "products", "variables", "differentials", "greek-bases", "greek-indices", "signed-scripts", "decimal-scripts", "signed-products",
    "long-scripts", "fenced-labels", "primes", "comma-indices", "compound-pairs", "chains",
    "functions", "function-parens", "function-products", "polynomials", "arguments", "groups",
    "operators", "nested", "brackets", "function-brackets", "braces", "absolute",
    "group-scripts", "rounding", "angles", "slash", "factorials", "numbers", "numeric-bases", "number-spacing", "surd-products", "tall-surds",
    "indexed-surds", "root-ratios", "operator-surds", "factorial-surds", "group-surds", "symbol-surds",
)
COMMANDS = {
    "frac", "tfrac", "prime", "thinspace", "sqrt", "partial", "mathrm", "alpha", "beta", "gamma", "delta",
    "epsilon", "varepsilon", "zeta", "eta", "theta", "kappa", "lambda", "mu",
    "nu", "xi", "pi", "rho", "sigma", "tau", "phi", "varphi", "chi", "psi",
    "omega", "vartheta", "iota", "varpi", "varrho", "varsigma", "upsilon",
    "Theta", "Lambda", "Xi", "Upsilon", "Gamma", "Delta", "Pi", "Sigma", "Phi", "Psi", "Omega",
    "sin", "cos", "tan", "sec", "cot", "csc", "sinh", "cosh", "tanh", "coth",
    "arctan", "arcsin", "arccos", "log", "ln", "exp",
    "times", "cdot", "div", "pm", "mp", "ast", "circ", "lbrack", "rbrack",
    "lbrace", "rbrace", "vert", "Vert", "lvert", "rvert", "lVert", "rVert",
    "lfloor", "rfloor", "lceil", "rceil", "langle", "rangle",
}


def references():
    for suite in SUITES:
        source = (TESTS / f"math-fraction-{suite}.mjs").read_text(encoding="utf-8")
        rows = json.loads(source.split("const rows=", 1)[1].split("];", 1)[0] + "]")
        for tex, width, height, depth in rows:
            # These suites contain only these math commands and simple
            # arithmetic. Refuse file operations or extra TeX primitives.
            rest = re.sub(r"\\([a-zA-Z]+|[{},|])", lambda m: "" if m[1] in COMMANDS or m[1] in "{},|" else m[0], tex)
            if not re.fullmatch(r"[a-zA-Z0-9 ' /!().,{}|\[\]_=+^-]+", rest):
                raise ValueError(f"Unexpected expression in {suite}: {tex}")
            yield tex, (width, height, depth)


def verify():
    rows = list(references())
    lines = [r"\documentclass[10pt]{article}", r"\usepackage{amsmath,amssymb}", r"\begin{document}"]
    for i, (tex, _) in enumerate(rows):
        lines.append(r"\setbox0=\hbox{$\textstyle " + tex + "$}")
        lines.append(r"\typeout{BOX" + str(i) + r":\the\wd0,\the\ht0,\the\dp0}")
    lines.append(r"\end{document}")
    with tempfile.TemporaryDirectory(prefix="fractions-") as tmp:
        path = Path(tmp) / "measure.tex"
        path.write_text("\n".join(lines) + "\n", encoding="ascii")
        subprocess.run(["pdflatex", "-halt-on-error", "-no-shell-escape", "-interaction=batchmode",
                        path.name], cwd=tmp, check=True, timeout=45)
        log = path.with_suffix(".log").read_text(errors="replace")
    boxes = re.findall(r"^BOX(\d+):([0-9.]+)pt,([0-9.]+)pt,([0-9.]+)pt$", log, re.M)
    if not rows or len(boxes) != len(rows):
        raise AssertionError(f"Expected {len(rows)} boxes, got {len(boxes)}")
    for i, ((tex, expected), (index, *values)) in enumerate(zip(rows, boxes)):
        actual = tuple(map(float, values))
        if i != int(index) or actual != expected:
            raise AssertionError(f"{tex} gave {actual}, expected {expected}")
    print(f"Verified width, height and depth for {len(rows)} inline fractions with pdfTeX")


if __name__ == "__main__":
    verify()
