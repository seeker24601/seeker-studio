# Web-sized Sword & Sorcery spell icons for the Art page, from the full-size icon art. Needs Pillow.
# Run from the repo root:
#   SPELL_ART_DIR=/path/to/art python scripts/spell-icons-export.py
# SPELL_ART_DIR holds the "spell-icons-level*-review/raw/" folders.
from PIL import Image
import glob, os
ART = os.environ['SPELL_ART_DIR'].rstrip('/') + '/'
OUT = 'assets/art/spells/'
os.makedirs(OUT + 'full', exist_ok=True)
def save(im, name):
    im.save(OUT + name, 'WEBP', quality=88, method=4); print(name, im.size, os.path.getsize(OUT + name) // 1024, 'KB')
# One icon for each of six schools of magic, so six backdrop colours show.
shown = ['antilife_shell', 'scrying', 'contagion', 'geas', 'summon_dragon', 'fabricate']
raw = {os.path.basename(f)[:-4]: f for f in glob.glob(ART + 'spell-icons-level*-review/raw/*.png')}
for name in shown:
    im = Image.open(raw[name]).convert('RGBA')
    save(im.resize((384, 384), Image.LANCZOS), f'{name}.webp')     # for the row on the page
    save(im.resize((768, 768), Image.LANCZOS), f'full/{name}.webp')  # for the full view
