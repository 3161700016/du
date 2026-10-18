"""位图 → 矢量：先做"闭合 + 只填小孔"的剪影提取，再描边。
用法: python trace.py in.png out.svg [speckle] [keep_hole_area]
"""
import sys
import numpy as np
import vtracer
from PIL import Image, ImageDraw, ImageFilter


def clean_mask(src, thr=110, close=6, keep_hole=3000):
    im = Image.open(src).convert("RGBA")
    a = np.asarray(im)[:, :, 3]
    m = Image.fromarray(a, mode="L").filter(ImageFilter.GaussianBlur(1.2))
    m = m.point(lambda v: 255 if v > thr else 0)
    # 形态学闭运算：先膨胀后腐蚀，把纹理缝隙糊上
    m = m.filter(ImageFilter.MaxFilter(close * 2 + 1)).filter(ImageFilter.MinFilter(close * 2 + 1))
    arr = np.asarray(m) > 127
    # 从边框泛洪得到外部，剩下的内部空洞按面积决定填不填
    pad = Image.new("L", (m.width + 2, m.height + 2), 0)
    pad.paste(m, (1, 1))
    inv = pad.point(lambda v: 255 if v == 0 else 0)
    ImageDraw.floodfill(inv, (0, 0), 128)
    inv_a = np.asarray(inv)
    holes = (inv_a == 255)
    mask = (np.asarray(pad) > 127)
    # 逐个空洞：面积小的填掉（纹理孔），大的保留（人形）
    from collections import deque
    seen = np.zeros_like(holes)
    H, W = holes.shape
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            if holes[y, x] and not seen[y, x]:
                q = deque([(y, x)])
                seen[y, x] = True
                px = []
                while q:
                    cy, cx = q.popleft()
                    px.append((cy, cx))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and holes[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
                if len(px) < keep_hole:
                    for cy, cx in px:
                        mask[cy, cx] = True
    out = Image.fromarray((mask[1:-1, 1:-1] * 255).astype(np.uint8), mode="L")
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    speckle = int(sys.argv[3]) if len(sys.argv) > 3 else 80
    keep = int(sys.argv[4]) if len(sys.argv) > 4 else 3000
    m = clean_mask(src, keep_hole=keep)
    bw = dst.replace(".svg", "_bw.png")
    Image.fromarray(255 - np.asarray(m), mode="L").convert("RGB").save(bw)
    vtracer.convert_image_to_svg_py(
        bw, dst, colormode="binary", hierarchical="cutout", mode="polygon",
        filter_speckle=speckle, corner_threshold=70, length_threshold=8.0,
        max_iterations=8, splice_threshold=45, path_precision=1,
    )
    txt = open(dst, encoding="utf-8").read()
    print(f"{m.size} paths={txt.count('<path')} bytes={len(txt)}")


if __name__ == "__main__":
    main()
