"""Optional data refresh. Run with the path to Rich 14.2.0's _emoji_codes.py.

This file and Rich are never run by the build. Cargo includes aliases.tsv,
which is also used by the offline browser and desktop completion list.
Source: https://github.com/Textualize/rich/blob/v14.2.0/rich/_emoji_codes.py
"""
import ast
from pathlib import Path
import re
import sys


def extract(source):
    # Read only a literal, never import the package or execute its code.
    codes = ast.literal_eval(ast.parse(source.read_text(encoding="utf-8")).body[0].value)
    aliases = {k: v for k, v in codes.items()
               if re.fullmatch(r"[a-z0-9+-][a-z0-9_+-]{0,47}", k)
               and "skin_tone" not in k}
    # Conventional short flag names and emoji presentation of common symbols.
    for code in "cn de es fr gb it jp kr ru us".split():
        aliases[code] = "".join(chr(0x1f1e6 + ord(c) - ord("a")) for c in code)
    aliases["uk"] = aliases["gb"]
    for key, glyph in aliases.items():
        if glyph in "❤⚠☀☁✈☺✌☹❄⚡✍✂✉☎✔✏☕✖":
            aliases[key] += "\ufe0f"
    folder = Path(__file__).parent
    data = "".join(f"{key}\t{aliases[key]}\n" for key in sorted(aliases))
    (folder / "aliases.tsv").write_bytes(data.encode("utf-8"))
    (folder / "LICENSE").write_bytes((source.parent / "LICENSE").read_bytes())


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
