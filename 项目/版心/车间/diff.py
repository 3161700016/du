import sys
import numpy as np
from PIL import Image


def stats(path):
    im = Image.open(path).convert("RGB")
    W, H = im.size
    a = np.asarray(im).astype(np.int16)
    lum = a.mean(axis=2)
    spread = a.max(axis=2) - a.min(axis=2)
    text = (lum > 140) & (spread < 26)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    gold = (r > 90) & (g > 55) & (b < g * 0.9) & (r - b > 25)

    def bbox(mask, y0, y1, x0, x1):
        sub = mask[y0:y1, x0:x1]
        ys, xs = np.where(sub)
        if not len(xs):
            return None
        return (xs.min() + x0, xs.max() + x0, ys.min() + y0, ys.max() + y0)

    out = {"size": (W, H)}
    out["title"] = bbox(text, int(H * 0.03), int(H * 0.12), 0, int(W * 0.80))
    out["credits"] = bbox(text, int(H * 0.42), int(H * 0.90), 0, int(W * 0.42))
    out["gold"] = bbox(gold, int(H * 0.20), H, 0, W)
    out["bg"] = tuple(int(v) for v in a[int(H * 0.55):int(H * 0.60), 20:60].reshape(-1, 3).mean(axis=0))
    ys, xs = np.where(text)
    if len(xs):
        tp = a[ys, xs]
        out["text_color"] = tuple(int(v) for v in tp.mean(axis=0))
    out["text_frac"] = float(text.mean())
    out["gold_frac"] = float(gold.mean())
    return out


def show(name, s):
    print(f"[{name}] {s['size'][0]}x{s['size'][1]}  bg={s['bg']}  text={s.get('text_color')}  text_frac={s['text_frac']:.4f}  gold_frac={s['gold_frac']:.4f}")
    for k in ("title", "credits", "gold"):
        v = s.get(k)
        if v:
            x0, x1, y0, y1 = v
            print(f"   {k:8s} x {x0}..{x1} (w {x1-x0+1})  y {y0}..{y1} (h {y1-y0+1})")


def main():
    a = stats(sys.argv[1])
    b = stats(sys.argv[2])
    show("原图", a)
    show("复原", b)
    print("\n--- 差值 ---")
    for k in ("title", "credits", "gold"):
        if a.get(k) and b.get(k):
            d = [b[k][i] - a[k][i] for i in range(4)]
            print(f"{k:8s} dx0={d[0]:+d} dx1={d[1]:+d} dy0={d[2]:+d} dy1={d[3]:+d}")
    if a.get("text_color") and b.get("text_color"):
        d = [b["text_color"][i] - a["text_color"][i] for i in range(3)]
        print(f"text_color dRGB={d}")
    d = [b["bg"][i] - a["bg"][i] for i in range(3)]
    print(f"bg dRGB={d}")
    print(f"text_frac ratio={b['text_frac']/max(a['text_frac'],1e-6):.2f}  gold_frac ratio={b['gold_frac']/max(a['gold_frac'],1e-6):.2f}")


if __name__ == "__main__":
    main()
