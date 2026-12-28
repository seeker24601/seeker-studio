"""Split the flat road scenes into scrolling layers for the Art page's pixel-art animation.

The four published scenes (assets/art/road-*.webp) share one landscape. Dawn, sunset and night are
the day landscape under a flat colour wash, and only the skies are painted separately. This script:
  1. reads the day landscape and recovers what the pickup hides from the dawn and night scenes,
  2. separates hills, far roadside (fence and bushes), road and near roadside by colour and row,
  3. fills what no scene shows and trims each layer so it repeats without a visible join,
  4. cuts the four cars from their sprites and draws each wheel's turning frames,
  5. writes the layer images and scene.json to assets/art/road/.

Run from the repository root:  python3 scripts/build-road-scene.py   (needs Pillow and numpy)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
ART = ROOT / 'assets' / 'art'
OUT = ART / 'road'
W, H = 384, 216
TIMES = ['dawn', 'day', 'sunset', 'night']
CARS = {'pickup': 'day', 'sedan': 'dawn', 'camper': 'sunset', 'wagon': 'night'}
SPRITE_BG = 0x1c1a17
HILL = [0x638291, 0x446569, 0x6d857d, 0x7491a5, 0x314e52]
ROAD = [0x545251, 0x777067, 0xc0b29a, 0xe9d2ac, 0x403f3f]
ASPHALT = [0x545251, 0x403f3f]
GRAVEL = [0xac8c66, 0x8d6e46, 0x5e4b3c, 0xc0b29a, 0x777067, 0xe9d2ac, 0x545251, 0x403f3f]
HILL_END, GRAVEL_TOP, ROAD_TOP, ROAD_END, TIP_TOP = 106, 117, 121, 180, 165   # rows
SKY_ROWS = 80
rng = np.random.default_rng(7)


def native(name, across):
    """A published picture at one value per art pixel."""
    a = np.array(Image.open(ART / f'{name}.webp').convert('RGB')).astype(np.int32)
    k = a.shape[1] // across
    small = a[k // 2::k, k // 2::k]
    assert np.array_equal(np.repeat(np.repeat(small, k, 0), k, 1), a), f'{name} is not a clean {k}x enlargement'
    return small


def key(a):
    return (a[..., 0] << 16) | (a[..., 1] << 8) | a[..., 2]


def unkey(k):
    return np.stack([(k >> 16) & 255, (k >> 8) & 255, k & 255], -1).astype(np.uint8)


def dilate(mask, n):
    out = mask.copy()
    for _ in range(n):
        grown = out.copy()
        grown[1:] |= out[:-1]; grown[:-1] |= out[1:]; grown[:, 1:] |= out[:, :-1]; grown[:, :-1] |= out[:, 1:]
        out = grown
    return out


# ---------- 1. scenes, cars and the colour wash ----------
scene = {t: native(f'road-{t}', W) for t in TIMES}
sprite = {c: native(f'car-{c}', 192) for c in CARS}
day = scene['day']
daykey = key(day)


def sprite_box(c):
    solid = key(sprite[c]) != SPRITE_BG
    ys, xs = np.nonzero(solid)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    return sprite[c][y0:y1, x0:x1], solid[y0:y1, x0:x1]


def locate(c, t):
    """Where the car sits in its scene: the offset at which each sprite colour lands on one scene colour."""
    body, solid = sprite_box(c)
    h, w = solid.shape
    cu, ci = np.unique(key(body)[solid], return_inverse=True)
    su, si = np.unique(key(scene[t]), return_inverse=True)
    si = si.reshape(H, W)
    best = (-1, None)
    for oy in range(70, H - h - 40):
        for ox in range(80, 120):
            joint = np.bincount(ci * len(su) + si[oy:oy + h, ox:ox + w][solid], minlength=len(cu) * len(su))
            score = joint.reshape(len(cu), len(su)).max(1).sum()
            if score > best[0]:
                best = (score, (ox, oy))
    return best[1], best[0] / solid.sum()


BASE = 169   # row below every car's tyres
place, mask = {}, {}
for c, t in CARS.items():
    body, solid = sprite_box(c)
    (ox, oy), share = locate(c, t)
    if share < .99:   # the camper in the sunset scene is an older drawing, so stand it on the same line
        ox, oy = (W - solid.shape[1]) // 2, BASE - solid.shape[0]
        m = np.zeros((H, W), bool); m[oy - 6:BASE + 3, ox - 8:ox + solid.shape[1] + 8] = True
    else:
        assert oy + solid.shape[0] == BASE, (c, oy)
        m = np.zeros((H, W), bool); m[oy:oy + solid.shape[0], ox:ox + solid.shape[1]] = solid
    place[c], mask[t] = (int(ox), int(oy)), m

# The wash is one colour laid over the day picture at one strength: out = in * (1 - a) + colour * a.
wash = {}
for t in ['dawn', 'sunset', 'night']:
    free = ~(mask['day'] | mask[t]); free[:112] = False
    lines = [np.polyfit(day[free][:, ch], scene[t][free][:, ch], 1) for ch in range(3)]
    a = 1 - float(np.mean([k for k, _ in lines]))
    wash[t] = {'lines': lines, 'colour': [float(b / a) for _, b in lines], 'ground': a}
for c, t in CARS.items():   # cars take the same colour at a lower strength
    if t in ('day', 'sunset'):
        continue
    body, solid = sprite_box(c)
    ox, oy = place[c]
    src = body[solid].astype(float); got = scene[t][oy:oy + solid.shape[0], ox:ox + solid.shape[1]][solid].astype(float)
    col = np.array(wash[t]['colour'])
    wash[t]['car'] = float(((got - src) * (col - src)).sum() / ((col - src) ** 2).sum())
ratio = np.mean([wash[t]['car'] / wash[t]['ground'] for t in ('dawn', 'night')])
wash['sunset']['car'] = wash['sunset']['ground'] * float(ratio)

# ---------- 2. ground and sky; recover what the pickup hides ----------
votes = np.zeros((H, W), int); seen = np.zeros((H, W), int)
for t in ['dawn', 'sunset', 'night']:
    pred = np.stack([np.polyval(wash[t]['lines'][ch], day[..., ch]) for ch in range(3)], 2)
    free = ~(mask['day'] | mask[t])
    votes += (np.abs(pred - scene[t]).max(2) < 2) & free; seen += free
ground = (votes == seen) & (seen > 0)
ground[85:] = True
ground[mask['day']] = True
ridge = np.argmax(ground, 0)                       # first ground row in each column
assert ridge.max() < SKY_ROWS - 2

palette = np.unique(daykey[ground & ~mask['day']])
pal_rgb = unkey(palette).astype(float)
groundkey = np.where(ground & ~mask['day'], daykey, -1)   # -1 = not known yet
for t in ['dawn', 'night']:
    tinted = np.stack([np.polyval(wash[t]['lines'][ch], pal_rgb[:, ch]) for ch in range(3)], 1)
    want = mask['day'] & ~dilate(mask[t], 2) & (groundkey < 0)
    ys, xs = np.nonzero(want)
    dist = np.abs(scene[t][ys, xs][:, None, :] - tinted[None]).max(2)
    pick = dist.argmin(1); ok = dist.min(1) <= 1.5
    groundkey[ys[ok], xs[ok]] = palette[pick[ok]]
known = groundkey >= 0
rows = np.arange(H)[:, None] * np.ones((1, W), int)

is_hill = np.isin(groundkey, HILL)
is_asphalt = np.isin(groundkey, ASPHALT)
is_road_colour = np.isin(groundkey, ROAD)


# ---------- 3. filling ----------
def components(shape, corners=True):
    """Number each connected group of set pixels. Pixels that touch only at a corner count as joined
    unless corners is False."""
    label = np.zeros(shape.shape, int); count = 0
    steps = [(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and (corners or not (dy and dx))]
    for y, x in zip(*np.nonzero(shape)):
        if label[y, x]:
            continue
        count += 1; label[y, x] = count; stack = [(y, x)]
        while stack:
            cy, cx = stack.pop()
            for dy, dx in steps:
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < shape.shape[0] and 0 <= nx < shape.shape[1] and shape[ny, nx] and not label[ny, nx]:
                    label[ny, nx] = count; stack.append((ny, nx))
    return label


LOOSE = 12   # pixels: a group smaller than this is a loose bit, not a plant or a patch of gravel


def settle(growth, top):
    """Sort loose pixels below row `top` between plants and gravel by where they lie, not by colour.
    A few plant-coloured pixels alone on the gravel are pebbles and stay on the ground; a few
    gravel-coloured pixels shut inside a plant are part of it and move with it."""
    out = growth.copy()
    label = components(growth)
    small = np.bincount(label.ravel(), minlength=label.max() + 1) < LOOSE
    highest = np.full(label.max() + 1, H); np.minimum.at(highest, label.ravel(), rows.ravel())
    out[growth & small[label] & (highest[label] >= top)] = False
    gaps = components(~out & (rows >= top), corners=False)
    out[(gaps > 0) & (np.bincount(gaps.ravel(), minlength=gaps.max() + 1) < LOOSE)[gaps]] = True
    return out


def fill_rows(keys, have, need):
    """Fill each needed pixel from a known pixel close by in its own row, so the row keeps its grain."""
    out = keys.copy()
    for y in np.nonzero(need.any(1))[0]:
        src_y = y
        while not have[src_y].any():
            src_y -= 1
        xs = np.nonzero(have[src_y])[0]
        for x in np.nonzero(need[y])[0]:
            near = xs[np.argsort(np.abs(xs - x))[:6]]
            out[y, x] = keys[src_y, rng.choice(near)]
    return out


def fill_shift(rgba, have, need, strip=24, reach=250):
    """Fill a hole from the same rows further along the layer, a strip at a time, choosing for each
    strip the distance at which the picture around the hole agrees best."""
    out = rgba.copy(); done = have.copy()
    ys = np.nonzero(need.any(1))[0]
    y0, y1 = max(ys.min() - 3, 0), min(ys.max() + 4, rgba.shape[0])
    cols = np.nonzero(need.any(0))[0]
    for start in range(cols.min(), cols.max() + 1, strip):
        sx0, sx1 = start, min(start + strip, cols.max() + 1)
        hole = need[y0:y1, sx0:sx1]
        if not hole.any():
            continue
        cx0, cx1 = max(sx0 - 6, 0), min(sx1 + 6, rgba.shape[1])
        best = (np.inf, None)
        for dx in range(-reach, reach + 1):
            if abs(dx) < strip or sx0 + dx < 0 or sx1 + dx > rgba.shape[1] or cx0 + dx < 0 or cx1 + dx > rgba.shape[1]:
                continue
            if not have[y0:y1, sx0 + dx:sx1 + dx][hole].all():
                continue
            both = done[y0:y1, cx0:cx1] & have[y0:y1, cx0 + dx:cx1 + dx]
            cost = 60 + abs(dx) * .01                       # nothing nearby to compare: take the closest source
            if both.sum() >= 12:
                a = out[y0:y1, cx0:cx1][both].astype(float); b = rgba[y0:y1, cx0 + dx:cx1 + dx][both].astype(float)
                cost = np.abs(a - b).sum(1).mean() + abs(dx) * .01
            if cost < best[0]:
                best = (cost, dx)
        dx = best[1]
        assert dx is not None, f'no source for columns {sx0}-{sx1}'
        out[y0:y1, sx0:sx1][hole] = rgba[y0:y1, sx0 + dx:sx1 + dx][hole]
        done[y0:y1, sx0:sx1][hole] = True
    return out


def rgba_of(keys, alpha):
    out = np.zeros(keys.shape + (4,), np.uint8)
    out[..., :3] = unkey(np.maximum(keys, 0)); out[..., 3] = np.where(alpha, 255, 0)
    out[~alpha] = 0
    return out


# Hills: everything below the ridge line down to where the bushes close over them.
below = (rows >= ridge[None, :]) & (rows < HILL_END)
hills_have = known & is_hill & below
hills = rgba_of(fill_rows(groundkey, hills_have, below & ~hills_have), below)

# Far roadside: fence, bushes and the gravel edge, see-through where the hills show. The gravel is
# filled here with the bushes and moved to the road's layer below.
far_rows = rows <= ROAD_TOP
far_solid = known & far_rows & ~is_hill & ~((rows == ROAD_TOP) & is_asphalt)
far_have = (known | ~ground) & far_rows
far = fill_shift(rgba_of(groundkey, far_solid), far_have, far_rows & ~far_have)
far[ROAD_TOP + 1:] = 0

# Road: complete rows of tarmac and painted lines under the gravel edge and the grass tips.
road_rows = (rows >= ROAD_TOP) & (rows < ROAD_END)
tips = known & (rows >= TIP_TOP) & (rows < ROAD_END) & ~is_road_colour
road_have = known & road_rows & ~tips & ~far_solid
edge = road_rows & ~road_have & ~mask['day']            # small gaps under gravel and grass: grain from the row
road_keys = fill_rows(groundkey, road_have, edge)
road = fill_shift(rgba_of(road_keys, road_rows), road_have | edge, road_rows & ~(road_have | edge), strip=47, reach=200)
road[:ROAD_TOP] = 0; road[ROAD_END:] = 0

# The gravel on both sides of the tarmac lies on the same ground as the road, so it belongs to the
# road's layer and moves with it. That layer is complete from the far gravel to the bottom of the
# picture: where bushes or plants stand in front, it is filled with the gravel of the same row.
assert known[ROAD_END:].all()
far_keys = key(far[..., :3].astype(np.int32))
far_solid = far[..., 3] > 0
bushes = settle(far_solid & ~((rows >= GRAVEL_TOP) & np.isin(far_keys, GRAVEL)), GRAVEL_TOP)
far_gravel = far_solid & ~bushes
plants = settle((known & (rows >= ROAD_END) & ~np.isin(groundkey, GRAVEL)) | tips, TIP_TOP)
near_ground = known & (rows >= ROAD_END) & ~plants
tarmac = road[..., 3] > 0
ground_have = far_gravel | near_ground | tarmac
ground_keys = np.where(far_gravel, far_keys, np.where(near_ground, groundkey, key(road[..., :3].astype(np.int32))))
ground_rows = rows >= GRAVEL_TOP
ground_keys = fill_rows(np.where(ground_have, ground_keys, -1), ground_have, ground_rows & ~ground_have)
for y in np.nonzero((ground_have.sum(1) < 40) & (np.arange(H) >= ROAD_END))[0]:   # rows the plants almost cover
    for x in np.nonzero(~ground_have[y])[0]:
        ground_keys[y, x] = ground_keys[ROAD_END + 2 + rng.integers(7), (x + rng.integers(-5, 6)) % W]
pebbles = tips & ~plants                               # loose specks on the tarmac itself
ground_keys[pebbles] = groundkey[pebbles]
road = rgba_of(ground_keys, ground_rows)

# What is left of the far roadside is the fence and the bushes, and of the near roadside the plants,
# with the tips that stand in front of the road.
far[far_gravel] = 0
near = rgba_of(groundkey, plants)


# ---------- 4. make each layer repeat ----------
def find_join(layer, lo, hi):
    """The width at which the layer's right end can be laid over its left end, and the path along
    which the two differ least."""
    width = layer.shape[1]
    f = layer.astype(float)
    best = (np.inf, None, None)
    for period in range(lo, hi + 1):
        o = width - period
        d = np.abs(f[:, period:period + o] - f[:, :o]).sum(2)          # right end against left end
        m = np.zeros((layer.shape[0], o + 1))
        m[:, 1:o] = d[:, :-1] + d[:, 1:]; m[:, 0] = 2 * d[:, 0]; m[:, o] = 2 * d[:, -1]
        acc = m.copy(); back = np.zeros(m.shape, int)
        for y in range(1, m.shape[0]):
            prev = np.full((5, o + 1), np.inf)
            for j, step in enumerate(range(-2, 3)):
                src = np.arange(o + 1) + step
                ok = (src >= 0) & (src <= o)
                prev[j, ok] = acc[y - 1, src[ok]] + abs(step) * 4
            j = prev.argmin(0); acc[y] += prev[j, np.arange(o + 1)]; back[y] = j - 2
        total = acc[-1].min()
        if total < best[0]:
            cut = np.zeros(m.shape[0], int); cut[-1] = acc[-1].argmin()
            for y in range(m.shape[0] - 1, 0, -1):
                cut[y - 1] = cut[y] + back[y, cut[y]]
            best = (total, period, cut)
    return best[1], best[2]


def joined(layer, period, cut):
    tile = layer[:, :period].copy()
    for y, s in enumerate(cut):
        tile[y, :s] = layer[y, period:period + s]
    return tile


def loop(layer, lo, hi):
    return joined(layer, *find_join(layer, lo, hi))


def crop_rows(layer):
    ys = np.nonzero(layer[..., 3].any(1))[0]
    return layer[ys.min():ys.max() + 1], int(ys.min())


layers = {}
for name, layer, lo, hi, speed in [('hills', hills, 300, 372, .07), ('far', far, 305, 313, .8),
                                   ('road', road, 300, 372, 1), ('near', near, 320, 372, 1.3)]:
    body, top = crop_rows(layer)
    layers[name] = {'image': loop(body, lo, hi), 'y': top, 'speed': speed}

# ---------- 5. skies ----------
# Each sky is a plain backdrop of a few colours with clouds in colours of their own. The backdrop
# stands still and is filled in behind the clouds and the hills from the plain colours of each row.
# The clouds become a layer that drifts. They have the same shapes at every time of day, so the four
# cloud layers are cut along one shared join and can fade into each other.
CLOUD_SPEED = .035
sky_keys = {t: np.where(~ground, key(scene[t]), -1) for t in TIMES}
cloudy = np.zeros((H, W), bool)
for t in TIMES:
    clear = sky_keys[t][:SKY_ROWS, 292:344]                    # a stretch of sky with no cloud in it
    cloudy |= (sky_keys[t] >= 0) & ~np.isin(sky_keys[t], np.unique(clear[clear >= 0]))


# A cloud that the hills cut off cannot drift away from them whole, so it is left out.
cloud_id = components(cloudy)
behind_hills = np.unique(cloud_id[cloudy & dilate(ground, 1)])
whole = cloudy & ~np.isin(cloud_id, behind_hills)

skies, clouds = {}, {}
sky_need = (rows < SKY_ROWS) & (ground | cloudy)
for t in TIMES:
    skies[t] = unkey(fill_rows(sky_keys[t], ~ground & ~cloudy & (rows < SKY_ROWS), sky_need)[:SKY_ROWS])
    clouds[t] = rgba_of(sky_keys[t], whole)[:SKY_ROWS]
cloud_top = int(np.nonzero(whole.any(1))[0].min()); cloud_end = int(np.nonzero(whole.any(1))[0].max()) + 1
join = find_join(clouds['day'][cloud_top:cloud_end], 300, 360)
clouds = {t: joined(clouds[t][cloud_top:cloud_end], *join) for t in TIMES}
# One group of clouds would come round again while it is still on screen, so the strip is the group
# followed by its mirror image. Both ends are clear sky, so the two halves meet without a join.
assert not any(clouds[t][:, [0, -1], 3].any() for t in TIMES)
clouds = {t: np.concatenate([clouds[t], clouds[t][:, ::-1]], 1) for t in TIMES}

# ---------- 6. cars and wheels ----------
TYRE_DARK = 70          # tyres are the darkest ring around each rim
FRAMES = 48           # steps in one turn of a wheel: small enough that a rim is seen to turn, not flicker


def wheels_of(body, solid):
    """The two rims: bright discs in the bottom of the sprite that a dark tyre closes off from the body."""
    h, w = solid.shape
    top = h - 36
    bright = (solid & (body.astype(float).mean(2) >= TYRE_DARK))[top:]
    label = np.zeros(bright.shape, int); boxes = []
    for y, x in zip(*np.nonzero(bright)):
        if label[y, x]:
            continue
        stack, cells = [(y, x)], []
        label[y, x] = len(boxes) + 1
        while stack:
            cy, cx = stack.pop(); cells.append((cy, cx))
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < bright.shape[0] and 0 <= nx < w and bright[ny, nx] and not label[ny, nx]:
                    label[ny, nx] = len(boxes) + 1; stack.append((ny, nx))
        ys, xs = np.array(cells).T
        boxes.append((xs.min(), ys.min() + top, xs.max() + 1, ys.max() + 1 + top, len(cells)))
    round_ones = [bx for bx in boxes if 10 <= bx[2] - bx[0] <= 22 and abs((bx[2] - bx[0]) - (bx[3] - bx[1])) <= 1 and bx[1] > top]
    rims = sorted(sorted(round_ones, key=lambda bx: -bx[4])[:2])
    assert len(rims) == 2, rims
    return rims


def turned(patch, angle):
    """The wheel turned about the patch centre (-1 is see-through). Each pixel takes the value most
    common under it in an 8x enlargement, so edges stay whole pixels and no colour is invented."""
    n = patch.shape[0]; s = 8
    big = np.repeat(np.repeat(patch, s, 0), s, 1)
    c = (n * s - 1) / 2
    yy, xx = np.mgrid[0:n * s, 0:n * s]
    dx, dy = xx - c, yy - c
    sx = np.rint(c + dx * np.cos(angle) + dy * np.sin(angle)).astype(int)
    sy = np.rint(c - dx * np.sin(angle) + dy * np.cos(angle)).astype(int)
    inside = (sx >= 0) & (sx < n * s) & (sy >= 0) & (sy < n * s)
    rot = np.where(inside, big[sy.clip(0, n * s - 1), sx.clip(0, n * s - 1)], -1)
    out = np.empty_like(patch)
    for y in range(n):
        for x in range(n):
            vals, counts = np.unique(rot[y * s:(y + 1) * s, x * s:(x + 1) * s], return_counts=True)
            out[y, x] = vals[counts.argmax()]
    return out


# A wheel is the rim and the tyre around it, out to the sprite's bottom edge where the tyre stands.
# The whole wheel turns, tread included. Its lower half is in full view in the sprite; the top of the
# tyre is partly under the wheel arch, so the upper half of the tyre is the lower half turned round.
# The body keeps a dark wheel well where the wheel was. The bodywork that stands in front of a wheel
# is kept as a piece of its own and drawn over the wheels, so a wheel can rise into its arch and the
# body can sink onto its springs without one showing through the other.
cars = {}
PAD = 6
for c in CARS:
    body, solid = sprite_box(c)
    h, w = solid.shape
    bkey = np.pad(np.where(solid, key(body), -1), PAD, constant_values=-1)
    lum = np.pad(body.astype(float).mean(2), PAD, constant_values=255)
    darkest = int(key(body)[solid][lum[PAD:-PAD, PAD:-PAD][solid].argmin()])
    wheels = []
    over = np.full(bkey.shape, -1)
    for x0, y0, x1, y1, _ in wheels_of(body, solid):
        rim = max(x1 - x0, y1 - y0)
        tyre = h - (y0 + rim / 2)                                  # radius, from the hub to the ground
        grow = int(np.ceil(tyre + 3 - rim / 2))
        size, ox, oy = rim + 2 * grow, x0 - grow, y0 - grow
        cell = (slice(oy + PAD, oy + PAD + size), slice(ox + PAD, ox + PAD + size))
        yy, xx = np.mgrid[0:size, 0:size]
        dist = np.hypot(xx - (size - 1) / 2, yy - (size - 1) / 2)
        in_rim, lower = dist <= rim / 2, yy >= (size - 1) / 2
        # Which dark pixels are tyre. Where nothing lies beyond the tyre (the open arc underneath the
        # car), its outline is exactly what the sprite shows, tread blocks included. Elsewhere dark
        # bodywork touches it, so there the tyre ends at its usual radius, measured on the open arc.
        dark = (bkey[cell] >= 0) & (lum[cell] < TYRE_DARK)
        spoke = np.floor((np.arctan2(yy - (size - 1) / 2, xx - (size - 1) / 2) + np.pi) / (2 * np.pi) * 72).astype(int) % 72
        beyond = (dist > tyre + 1.6) & (dist <= tyre + 3.2)
        is_open = np.array([(beyond & (spoke == b)).any() and (bkey[cell][beyond & (spoke == b)] < 0).all() for b in range(72)])
        reach = [dist[dark & (spoke == b) & (dist <= tyre + 1.6)].max() for b in np.nonzero(is_open)[0]
                 if (dark & (spoke == b) & (dist <= tyre + 1.6)).any()]
        usual = float(np.median(reach))
        inside = dist <= usual + .5
        mine = (dark & (inside | (is_open[spoke] & (dist <= usual + 1.6)))) | ((bkey[cell] >= 0) & in_rim)
        # Lighter pixels inside the tyre are bodywork if they join the body outside it; a few on their
        # own are marks on the tyre and turn with it.
        light = components((bkey[cell] >= 0) & ~dark & ~in_rim)
        bodywork = np.unique(light[(light > 0) & ~inside])
        mine |= (light > 0) & inside & ~np.isin(light, bodywork)
        wheel = np.where(mine & (lower | in_rim), bkey[cell], -1)
        wheel = np.where(~lower & ~in_rim, wheel[::-1, ::-1], wheel)
        frames = [turned(wheel, 2 * np.pi * i / FRAMES) for i in range(FRAMES)]
        over[cell] = np.where(mine, -1, bkey[cell])
        bkey[cell] = np.where(mine, np.where(lower, -1, darkest), bkey[cell])
        wheels.append({'x': int(ox), 'y': int(oy), 'size': int(size), 'tyre': float(tyre), 'usual': usual,
                       'open': int(is_open.sum()), 'frames': frames})
    assert wheels[0]['size'] == wheels[1]['size']
    cars[c] = {'body': bkey[PAD:-PAD, PAD:-PAD], 'over': over[PAD:-PAD, PAD:-PAD], 'wheels': wheels, 'at': place[c]}

# ---------- 7. write ----------
if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)

    def save(arr, name):
        Image.fromarray(arr).save(OUT / name, lossless=True, quality=100, method=6)

    meta = {'width': W, 'height': H, 'skyRows': SKY_ROWS, 'times': TIMES, 'layers': [], 'cars': {}, 'wash': {}}
    save(np.concatenate([skies[t] for t in TIMES], 0), 'skies.webp')
    save(np.concatenate([clouds[t] for t in TIMES], 0), 'clouds.webp')
    meta['clouds'] = {'y': cloud_top, 'width': clouds['day'].shape[1], 'height': cloud_end - cloud_top, 'speed': CLOUD_SPEED}
    for name, layer in layers.items():
        save(layer['image'], f'{name}.webp')
        meta['layers'].append({'name': name, 'y': layer['y'], 'width': layer['image'].shape[1],
                               'height': layer['image'].shape[0], 'speed': layer['speed'],
                               'front': name == 'near'})   # the near roadside is drawn over the car
    for t in TIMES:
        meta['wash'][t] = ({'colour': [0, 0, 0], 'ground': 0, 'car': 0} if t == 'day' else
                           {'colour': [round(v) for v in wash[t]['colour']], 'ground': round(wash[t]['ground'], 3),
                            'car': round(wash[t]['car'], 3)})
    # One sheet: each car's body without its wheels, the bodywork in front of the wheels, then the rear
    # wheel's frames and the front wheel's.
    sheet_w = max(max(car['body'].shape[1], car['wheels'][0]['size'] * FRAMES) for car in cars.values())
    strips, y = [], 0
    for c, car in cars.items():
        h, w = car['body'].shape
        n = car['wheels'][0]['size']
        block = np.full((2 * h + 2 * n, sheet_w), -1)
        block[:h, :w] = car['body']
        block[h:2 * h, :w] = car['over']
        for j, wheel in enumerate(car['wheels']):
            for i, frame in enumerate(wheel['frames']):
                block[2 * h + j * n:2 * h + (j + 1) * n, i * n:(i + 1) * n] = frame
        meta['cars'][c] = {'x': car['at'][0], 'y': car['at'][1], 'width': w, 'height': h, 'sheetY': y,
                           'overSheetY': y + h, 'wheelSheetY': y + 2 * h, 'wheelSize': n, 'tyre': car['wheels'][0]['tyre'], 'frames': FRAMES,
                           'wheels': [[wh['x'], wh['y']] for wh in car['wheels']]}
        strips.append(rgba_of(block, block >= 0)); y += 2 * h + 2 * n
    save(np.concatenate(strips, 0), 'cars.webp')
    (OUT / 'scene.json').write_text(json.dumps(meta, separators=(',', ':')) + '\n')
    print('wrote', ', '.join(sorted(f.name for f in OUT.iterdir())))
