"""Reconstruct every expected byte from the three actual visible row numbers."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

ENGINES = ("chromium", "webkit", "firefox")


def expected(rows):
    if (not isinstance(rows, list) or len(rows) != 3
            or any(type(r) is not int for r in rows)
            or not (210 <= rows[0] < rows[1] < 3200 and rows[1] >= 407 and 0 <= rows[2] <= 140)):
        raise ValueError("invalid down, down, up row sequence")
    replacements = dict(zip(rows, ("甲🌿", "乙🍁", "丙🌾")))
    cluster = "👩🏽‍💻".encode()
    digest, size = sha256(), 0

    def write(part):
        nonlocal size
        digest.update(part)
        size += len(part)

    write(b"\xef\xbb\xbf")
    for index in range(3200):
        ending = b"\r\n\r\n" if index % 3 else b"\n\n"
        prefix = f"R{index:05d} x".encode()
        text = " **测量** 中文 e\u0301 ".encode()
        pad = 1024 - sum(map(len, (ending, prefix, cluster, text)))
        value = replacements[index].encode() if index in replacements else cluster
        write(prefix + value + text + b"i" * pad + ending)
    write("没有末尾换行🌱".encode())
    return size, digest.hexdigest()


def verify(lines):
    owner, results = None, {}
    for line in lines:
        if line in ENGINES:
            owner = line
        elif line.startswith('{"steps":'):
            if not owner or owner in results:
                raise ValueError("unexpected or duplicate engine")
            entry = json.loads(line)
            rows = entry.get("rows")
            size, digest = expected(rows)
            if entry.get("bytes") != size or entry.get("sha256") != digest:
                raise ValueError(f"{owner} byte count or digest mismatch at {rows}")
            results[owner] = rows
    if set(results) != set(ENGINES):
        raise ValueError("incomplete engine receipts")
    return results


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("record", type=Path, nargs="+")
    for path in cli.parse_args().record:
        print(path, verify(path.read_text(encoding="utf-8").splitlines()))
