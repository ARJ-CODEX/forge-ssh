#!/usr/bin/env python3
"""Generate FORGE SSH icons: glossy black rounded square, gold terminal window with red prompt and key.
No white anywhere (verified after rendering)."""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
S = 1024
RED = (204, 20, 32, 255); DRED = (122, 8, 18, 255)
GOLD = (236, 178, 42, 255); DGOLD = (146, 102, 10, 255)
DARK = (38, 30, 24, 255)
def base():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([24, 24, S-24, S-24], radius=210, fill=(18, 13, 10, 255))
    d.rounded_rectangle([24, 24, S-24, S-24], radius=210, outline=(212, 160, 32, 255), width=14)
    gloss = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(gloss).ellipse([-260, -420, 760, 340], fill=(255, 190, 60, 46))
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([24, 24, S-24, S-24], radius=210, fill=255)
    gloss.putalpha(Image.composite(gloss.getchannel('A'), Image.new('L', (S, S), 0), mask))
    img.alpha_composite(gloss)
    return img, ImageDraw.Draw(img)
def render():
    img, d = base()
    d.rounded_rectangle([196, 236, 828, 788], radius=48, fill=(24, 18, 12, 255))
    d.rounded_rectangle([196, 236, 828, 788], radius=48, outline=GOLD, width=14)
    d.rounded_rectangle([196, 236, 828, 340], radius=48, fill=GOLD)
    d.rectangle([196, 300, 828, 340], fill=GOLD)
    for i, x in enumerate([252, 332, 412]):
        d.ellipse([x, 268, x + 44, 312], fill=RED if i == 0 else DARK)
    d.line([(280, 440), (380, 520), (280, 600)], fill=RED, width=44, joint='curve')
    d.rounded_rectangle([440, 576, 700, 624], radius=22, fill=GOLD)
    d.ellipse([596, 396, 716, 516], outline=GOLD, width=34)
    d.line([(680, 492), (770, 582)], fill=GOLD, width=34)
    d.line([(724, 536), (784, 476)], fill=GOLD, width=28)
    return img
def main():
    os.makedirs(OUT, exist_ok=True)
    b = render()
    for size in (512, 256, 128, 64, 48):
        icon = b.resize((size, size), Image.LANCZOS)
        bad = sum(1 for r, g, bl, a in icon.convert('RGBA').getdata()
                  if a > 200 and r > 240 and g > 240 and bl > 240)
        assert bad == 0, f'icon-{size} has {bad} near-white pixels'
        icon.save(os.path.join(OUT, f'icon-{size}.png'))
        print(f'icon-{size}.png ok, near-white pixels: 0')
if __name__ == '__main__':
    main()
