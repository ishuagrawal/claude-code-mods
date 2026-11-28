"""Holds the Grok Bot face still while its eyes move.

The app's working clips slide the body around (it hops and sways), which a
small slot beside text cuts off. This keeps the body centred at (20, 20) in
every keyframe and moves the eyes with it, so the eyes still do everything
they did, relative to the face.

    python3 -I steady.py <mod>/hooks/face.ts    (rewrites the keyframes in place)

write.py applies the same step to a freshly baked loop.
"""
import re
import sys

CENTRE = 20.0
RADIUS = 12.0


def fmt(n):
    s = f"{round(n, 1):.1f}"
    s = s.rstrip('0').rstrip('.') if '.' in s else s
    return '0' if s in ('-0', '') else s


def centre_of(body_d):
    # The body is a circle drawn from its rightmost point: M cx+r cy A r r ...
    m = re.match(r'M(-?[\d.]+) (-?[\d.]+)', body_d)
    return float(m.group(1)) - RADIUS, float(m.group(2))


def shift_points(d, dx, dy):
    # Eyes are polylines: M x y x y ... Z, one per eye.
    def move(match):
        nums = [float(n) for n in match.group(1).split()]
        pts = ' '.join(f"{fmt(nums[i] + dx)} {fmt(nums[i + 1] + dy)}" for i in range(0, len(nums), 2))
        return f"M{pts}Z"

    return re.sub(r'M([^MZ]*)Z', move, d)


def steady(body, eyes):
    """`body` and `eyes`: the keyframes joined with ';'. Returns both, the body still."""
    bodies, eyes_list = body.split(';'), eyes.split(';')
    still = f"M{fmt(CENTRE + RADIUS)} {fmt(CENTRE)}A12 12 0 0 0 {fmt(CENTRE)} {fmt(CENTRE - RADIUS)}A12 12 0 0 0 {fmt(CENTRE - RADIUS)} {fmt(CENTRE)}A12 12 0 0 0 {fmt(CENTRE)} {fmt(CENTRE + RADIUS)}A12 12 0 0 0 {fmt(CENTRE + RADIUS)} {fmt(CENTRE)}Z"
    out_eyes = []
    for b, e in zip(bodies, eyes_list):
        cx, cy = centre_of(b)
        out_eyes.append(shift_points(e, CENTRE - cx, CENTRE - cy))

    return ';'.join(still for _ in bodies), ';'.join(out_eyes)


if __name__ == '__main__':
    path = sys.argv[1]
    src = open(path).read()
    body = re.search(r'body: "([^"]*)"', src).group(1)
    eyes = re.search(r'eyes: "([^"]*)"', src).group(1)
    new_body, new_eyes = steady(body, eyes)
    src = src.replace(f'body: "{body}"', f'body: "{new_body}"').replace(f'eyes: "{eyes}"', f'eyes: "{new_eyes}"')
    src = src.replace('holes in the body, and so does this.', 'holes in the body, and so does this. The body is held still (steady.py), so only\n// the eyes move and nothing hops out of a small slot.')
    open(path, 'w').write(src)
    print('steadied', path, len(body.split(';')), 'keyframes')
