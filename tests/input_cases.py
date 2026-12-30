"""Fixtures and checks for the isolated Mac first-input driver."""
import math

MIB = 1 << 20
NOTES = '首段 **测试** 与中文输入响应。\n\n'.encode()
LINE = '首段 **测试** 与中文输入响应。👩🏽‍💻 '.encode()


# Same file size, same first characters. Separate shaping, inline Markdown
# and TeX costs before comparing the combined cases.
LONG_LINES = {
    'line': LINE,
    'emoji': '首段 测试 与中文输入响应。👩🏽‍💻 '.encode(),
    'bold': '首段 **测试** 与中文输入响应。 '.encode(),
    'powers': '首段 $x^2$ 与中文输入响应。👩🏽‍💻 '.encode(),
    'fractions': r'首段 $\frac{1}{\sqrt{x+1}}$ 与中文输入响应。 '.encode(),
    'tight': r'首段$\frac{1}{\sqrt{x+1}}$，与中文输入响应。'.encode(),
    'parens': r'首段\(\frac{1}{\sqrt{x+1}}\)，与中文输入响应。'.encode(),
    'mixed': r'首段 **测试** \(\frac{1}{2}\) 与中文输入响应。 '.encode(),
}
FRACTIONS = ('fractions', 'tight', 'parens', 'mixed')
PICTURE = r'首段 ![日出](dawn.png) **清晨** \(\frac{1}{2}\) 米。'
PICTURES = {
    'picture-rows': (PICTURE + '\n\n').encode(),
    'picture-line': (PICTURE + ' ').encode(),
    'picture-sized': (PICTURE.replace('![日出](dawn.png)', '<img src="dawn.png" alt="日出" width="24">') + ' ').encode(),
}


def samples(extended=False, rich=False, pictures=False):
    if pictures:
        return [(name, 100) for name in PICTURES]
    if rich:
        return [(name, 100) for name in ('rows', *LONG_LINES)]
    standard = [('note', 0), ('rows', 1), ('rows', 16), ('rows', 1024)]
    return (standard + [('empty', 0), ('rows', 100), ('line', 100)]) if extended else standard


def fixture(path, shape, mib):
    if shape in ('empty', 'note') and not mib:
        data = b'' if shape == 'empty' else NOTES
        size, count = len(data), 1
    elif (shape == 'rows' or shape in LONG_LINES or shape in PICTURES) and 1 <= mib <= 1024:
        line = PICTURES.get(shape, LONG_LINES.get(shape, NOTES))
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
    picture = shape in PICTURES
    if picture or shape in ('emoji', 'bold', 'powers', *FRACTIONS) or 'preview' in item:
        later = item.get('following_ms')
        if not isinstance(later, list) or len(later) != 7 or any(
                type(t) not in (int, float) or not math.isfinite(t) or t < 0 for t in later):
            raise ValueError('missing or invalid follow-up timings')
        preview = item.get('preview', {})
        if not isinstance(preview, dict):
            raise ValueError('missing preview')
        for key in ('nodes', 'units', 'formulas', 'fractions', 'powers', 'bold'):
            value = preview.get(key)
            if type(value) is not int or value < 0:
                raise ValueError(key)
        if picture:
            for key in ('pictures', 'activePictures', 'activeFractions'):
                if type(preview.get(key)) is not int or preview[key] < 1:
                    raise ValueError(key)
            if preview['pictures'] < preview['activePictures'] or preview['fractions'] < preview['activeFractions']:
                raise ValueError('initial preview is missing pictures or fractions')
            if preview.get('retained') is not True or preview.get('decoded') is not True:
                raise ValueError('images or fractions lost on first input')
        if (not preview['nodes'] or not preview['units']
                or bool(preview['formulas']) != (picture or shape in ('powers', *FRACTIONS))
                or bool(preview['powers']) != (shape == 'powers')
                or bool(preview['fractions']) != (picture or shape in FRACTIONS)
                or bool(preview['bold']) != (picture or shape in ('rows', 'line', 'bold', 'mixed'))):
            raise ValueError('incorrect reading layout')
    return {**item, 'shape': shape, 'round': trial, 'bytes': size}
