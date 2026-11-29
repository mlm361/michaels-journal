"""Draw two original 88x31 retro buttons for Michael's Journal, in the style of the classic W3C
valid buttons: Valid HTML5 and JSON Feed Valid. Writes a 4x preview PNG to the scratchpad and,
with --write, AVIF files into the journal's static/img/badges."""
import sys
from PIL import Image, ImageDraw, ImageFont

FONTS = 'C:/Windows/Fonts/'
W, H = 88, 31
BORDER = (90, 90, 90, 255)
CHECK = (139, 0, 0, 255)


def font(name, size):
    return ImageFont.truetype(FONTS + name, size)


def check(d, x, y):
    # A bold check mark like the W3C buttons, about 9x8 px, anchored at its top-left.
    d.line([(x, y + 4), (x + 3, y + 8), (x + 10, y)], fill=CHECK, width=3)


LEFT = 27      # left panel is 0..LEFT
TEXT_X = LEFT + 4
CHECK_X = 75


def fit(d, text, limit, sizes=(11, 10, 9, 8, 7)):
    # Largest Tahoma Bold size whose rendered width fits in `limit` pixels.
    for size in sizes:
        f = font('tahomabd.ttf', size)
        if d.textlength(text, font=f) <= limit:
            return f
    return font('tahomabd.ttf', sizes[-1])


def frame(panel_left, panel_right):
    im = Image.new('RGBA', (W, H), panel_right)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, LEFT, H - 1], fill=panel_left)
    d.rectangle([0, 0, W - 1, H - 1], outline=BORDER)
    d.line([(LEFT + 1, 1), (LEFT + 1, H - 2)], fill=(150, 150, 150, 255))
    return im, d


def html5():
    im, d = frame((255, 255, 255, 255), (252, 214, 110, 255))
    # left: an orange shield with a white 5 (a simple drawing, after the CC BY 3.0 W3C HTML5 logo)
    d.polygon([(4, 4), (24, 4), (22, 23), (14, 27), (6, 23)], fill=(227, 79, 38, 255))
    d.polygon([(14, 6), (22, 6), (20.5, 22), (14, 25)], fill=(240, 101, 41, 255))
    d.text((14, 15), '5', font=font('verdanab.ttf', 14), fill=(255, 255, 255, 255), anchor='mm')
    # right: VALID / HTML5 and the check
    d.text((TEXT_X, 4), 'VALID', font=fit(d, 'VALID', W - 3 - TEXT_X), fill=(20, 20, 20, 255))
    d.text((TEXT_X, 16), 'HTML5', font=fit(d, 'HTML5', CHECK_X - 2 - TEXT_X), fill=(20, 20, 20, 255))
    check(d, CHECK_X, 16)
    return im


def jsonfeed():
    im, d = frame((255, 255, 255, 255), (150, 220, 95, 255))
    # left: curly braces, the shape everyone reads as JSON (not the JSON Feed logo)
    d.text((14, 14), '{ }', font=font('verdanab.ttf', 13), fill=(46, 110, 40, 255), anchor='mm')
    d.text((TEXT_X, 4), 'JSON FEED', font=fit(d, 'JSON FEED', W - 3 - TEXT_X), fill=(20, 20, 20, 255))
    d.text((TEXT_X, 16), 'VALID', font=fit(d, 'VALID', CHECK_X - 2 - TEXT_X), fill=(20, 20, 20, 255))
    check(d, CHECK_X, 16)
    return im


badges = {'journal-valid-html5': html5(), 'journal-valid-jsonfeed': jsonfeed()}
sheet = Image.new('RGBA', (W * 2 + 20, H), (240, 240, 240, 255))
for i, im in enumerate(badges.values()):
    sheet.paste(im, (i * (W + 20), 0), im)
sheet.resize((sheet.width * 5, H * 5), Image.NEAREST).save(sys.argv[1])
if '--write' in sys.argv:
    out = 'C:/Users/mlm36/Documents/michaels-journal/static/img/badges/'
    for name, im in badges.items():
        im.save(out + name + '.avif', 'AVIF', quality=100, subsampling='4:4:4', speed=0)
        print('wrote', name + '.avif', im.size)
