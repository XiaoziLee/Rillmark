"""Fixtures and checks for the isolated Mac first-input driver."""
import math

MIB = 1 << 20
NOTES = '首段 **测试** 与中文输入响应。\n\n'.encode()
LINE = '首段 **测试** 与中文输入响应。👩🏽‍💻 '.encode()


def samples(extended):
    standard = [('note', 0), ('rows', 1), ('rows', 16), ('rows', 1024)]
    return (standard + [('empty', 0), ('rows', 100), ('line', 100)]) if extended else standard


def fixture(path, shape, mib):
    if shape in ('empty', 'note') and not mib:
        data = b'' if shape == 'empty' else NOTES
        size, count = len(data), 1
    elif shape in ('rows', 'line') and 1 <= mib <= 1024:
        line = LINE if shape == 'line' else NOTES
        data = (line * (MIB // len(line))).ljust(MIB, b' ')
        size, count = MIB * mib, mib
    else:
        raise ValueError('invalid sample')
    with path.open('xb') as f:
        for _ in range(count):
            if f.write(data) != len(data):
                raise OSError('incomplete input fixture')
    if path.stat().st_size != size:
        raise OSError('incorrect fixture size')
    return size


def reading(records, shape, size, trial):
    if len(records) != 1 or 'error' in records[0]:
        raise ValueError(records)
    item, paged = records[0], size > 2 * MIB
    if (item.get('large') is not paged or item.get('patches') != int(paged)
            or not isinstance(item.get('hidden'), bool)
            or item.get('blank') is not (shape == 'empty')):
        raise ValueError(item)
    for key in ('layout_ms', 'activate_ms', 'input_ms', 'host_ms'):
        value = item.get(key)
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            raise ValueError(key)
    return {**item, 'shape': shape, 'round': trial, 'bytes': size}
