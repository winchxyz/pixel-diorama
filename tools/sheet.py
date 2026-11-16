# Tiles the first frame of each given folder into one sheet: python tools/sheet.py out.png dir1 dir2 ...
import sys
from PIL import Image

out, dirs = sys.argv[1], sys.argv[2:]
ims = [Image.open(d + "/f_0000.png").convert("RGB") for d in dirs]
cols = 2 if len(ims) > 1 else 1
w, h = 960, 540
rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (cols * w, rows * h))
for i, im in enumerate(ims):
    im.thumbnail((w, h), Image.NEAREST)
    sheet.paste(im, ((i % cols) * w + (w - im.width) // 2, (i // cols) * h + (h - im.height) // 2))
sheet.save(out)
