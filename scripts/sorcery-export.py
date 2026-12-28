# Web-sized Sword & Sorcery pictures for the Art page, from the captures made by sorcery-capture.mjs and the
# game's own art files. Needs Pillow. Run from the repo root:
#   GAME_DIR=/path/to/game SHOTS_DIR=/path/to/shots python scripts/sorcery-export.py
from PIL import Image
import os
SHOTS = os.environ['SHOTS_DIR'].rstrip('/') + '/'
GAME = os.environ['GAME_DIR'].rstrip('/') + '/'
OUT = 'assets/art/sorcery/'
def save(im, name, **kw):
    im.save(OUT + name, 'WEBP', method=6, **kw); print(name, im.size, os.path.getsize(OUT + name) // 1024, 'KB')
half = lambda im: im.resize((im.width // 2, im.height // 2), Image.BOX)
view = Image.open(SHOTS + 'final-view.png').convert('RGB')
# Frame the picture on the two portraits: their middle is measured below the city band, where nothing else is drawn.
low = view.crop((0, view.height * 2 // 3, view.width, view.height * 9 // 10)).convert('L').point(lambda v: 255 if v > 28 else 0)
left, _, right, _ = low.getbbox()
wide = 2200
x = min(max((left + right - wide) // 2, 0), view.width - wide)
view = view.crop((x, 40, x + wide, 1200))   # and trim the empty black above and below
save(view, 'view-full.webp', quality=90)
save(half(view), 'view.webp', quality=90)
for src, name in [('species-human-city', 'city'), ('species-orc-fort', 'fort'), ('species-halfling-farmlands', 'farmlands'), ('species-dwarf-gate', 'gate'), ('species-elf-hall', 'hall')]:
    im = Image.open(GAME + f'src/assets/art/scenes/{src}.webp').convert('RGB')
    save(im, f'bg-{name}.webp', quality=88)
    w = im.height * 3 // 2; t = im.crop(((im.width - w) // 2, 0, (im.width + w) // 2, im.height)).resize((300, 200), Image.LANCZOS)
    save(t, f'thumb-{name}.webp', quality=82)
# Height of each character next to a human. The game draws its dwarves at .95; the line-up makes the difference plain.
cast_of = [('brynja-ironvein', .78), ('elena-fenwick', 1), ('noggle', .68), ('miriel', .94)]
tall, gap = 760, 40
parts = []
for name, height in cast_of:
    sprite = Image.open(GAME + f'public/premades/{name}/sprite-v1.webp').convert('RGBA')
    sprite = sprite.crop(sprite.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox())
    high = round(tall * height)
    parts.append(sprite.resize((round(sprite.width * high / sprite.height), high), Image.LANCZOS))
cast = Image.new('RGBA', (sum(p.width for p in parts) + gap * (len(parts) - 1), max(p.height for p in parts)), (0, 0, 0, 0))
x = 0
for p in parts: cast.alpha_composite(p, (x, cast.height - p.height)); x += p.width + gap
save(cast, 'cast.webp', quality=88)

# Small 2:1 pictures for the fading 2D art tile at the top of the Art page, from both 2D projects.
for src, name in [(OUT + 'view.webp', 'sorcery-view'), ('assets/art/bus-stop-day.webp', 'bus-stop'), (OUT + 'bg-farmlands.webp', 'farmlands'),
                  ('assets/art/fish-alley.webp', 'fish-alley'), (OUT + 'bg-fort.webp', 'fort')]:
    im = Image.open(src).convert('RGB')
    if im.width > im.height * 2: w = im.height * 2; im = im.crop(((im.width - w) // 2, 0, (im.width + w) // 2, im.height))
    else: h = im.width // 2; im = im.crop((0, (im.height - h) // 2, im.width, (im.height + h) // 2))
    im.resize((800, 400), Image.LANCZOS).save(f'assets/art/index/{name}.webp', 'WEBP', quality=82, method=6)

