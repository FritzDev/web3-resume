"""Make the two pixel-art portraits used by the terminal look from your real photo.

Usage:  python3 pixelate.py path/to/photo.jpg [out_dir]
Needs:  pip install pillow
Writes: portrait-px40.png (final, 40x50 grid) and portrait-px80.png (intermediate, 80x100 grid),
        both upscaled to 400x500 with hard pixel edges, mapped to the terminal green palette.
Crop your photo to 4:5 (portrait) first for best results.
"""
import sys, os
from PIL import Image, ImageOps

PALETTE = [(10, 15, 12), (18, 37, 26), (30, 77, 51), (46, 138, 87), (74, 222, 128), (201, 245, 215)]

def pixelate(src, cols, out_w=400):
    rows = int(cols * 1.25)
    g = ImageOps.autocontrast(ImageOps.grayscale(ImageOps.fit(src, (800, 1000))), cutoff=1)
    g = g.resize((cols, rows), Image.BILINEAR)
    out = Image.new('RGB', g.size)
    for x in range(cols):
        for y in range(rows):
            i = min(len(PALETTE) - 1, g.getpixel((x, y)) * len(PALETTE) // 256)
            out.putpixel((x, y), PALETTE[i])
    return out.resize((out_w, int(out_w * 1.25)), Image.NEAREST)

if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    src = Image.open(sys.argv[1]).convert('RGB')
    out = sys.argv[2] if len(sys.argv) > 2 else '.'
    os.makedirs(out, exist_ok=True)
    pixelate(src, 40).save(os.path.join(out, 'portrait-px40.png'))
    pixelate(src, 80).save(os.path.join(out, 'portrait-px80.png'))
    print('Wrote portrait-px40.png and portrait-px80.png to', out)
