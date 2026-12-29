"""Create a separate continuous-scroll Mac smoke sample. Never overwrite edits."""
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
sample = root / "test-results/连续排版测试.md"


def document():
    intro = r"""# 连续排版测试

将小球从静止释放，观察它的落距如何随时间改变。忽略空气阻力，取重力加速度为每秒平方 9.8 米。

$$
s = \frac{1}{2}gt^2 \tag{A}\label{fall}
$$

| 时间（秒） | 落距（米） |
| ---: | ---: |
| 1 | 4.9 |
| 2 | 19.6 |
| 3 | 44.1 |

启用行内公式后，可在这里看到式 $\eqref{fall}$ 的编号。

"""
    body = ''.join(f'## 观测记录 {i}\n\n记录 **小球位置** 和速度，表格中每一行对应一次观测。对照第 {i} 次读数。\n\n' for i in range(1, 25001))
    tail = '## 全文末尾\n\n已核对原始记录。'
    return b'\xef\xbb\xbf' + (intro + body + tail).replace('\n', '\r\n').encode()


if __name__ == '__main__':
    original = document()
    assert len(original) > 2 * 1024 * 1024
    if '--verify' in sys.argv:
        changed = original.replace(br'\tag{A}', br'\tag{B}', 1)
        assert changed != original
        assert sample.read_bytes() == changed, "saved bytes differ outside the tag"
        print(f"Verified {len(changed):,} bytes including BOM, CRLF and file tail")
    else:
        sample.parent.mkdir(exist_ok=True)
        with sample.open('xb') as stream:
            stream.write(original)
        print(sample, len(original))
