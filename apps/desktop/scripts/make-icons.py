"""Generate the app, tray and installer icons (requires Pillow: pip install pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "resources"
BUILD = ROOT / "build"
RES.mkdir(exist_ok=True)
BUILD.mkdir(exist_ok=True)


def draw(size: int, bg: str, line: str) -> Image.Image:
    s = size * 4  # draw large, then downscale for smooth edges
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s // 5, fill=bg)
    # A pulse line: activity.
    pts = [(0.14, 0.55), (0.34, 0.55), (0.43, 0.30), (0.55, 0.75), (0.64, 0.45), (0.70, 0.55), (0.86, 0.55)]
    d.line([(x * s, y * s) for x, y in pts], fill=line, width=max(2, s // 11), joint="curve")
    return img.resize((size, size), Image.LANCZOS)


draw(256, "#2f5bc4", "#ffffff").save(RES / "icon.png")
draw(32, "#2f5bc4", "#ffffff").save(RES / "tray.png")
draw(32, "#94a3b8", "#ffffff").save(RES / "tray-paused.png")
big = draw(256, "#2f5bc4", "#ffffff")
big.save(BUILD / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("Icons written to", RES, "and", BUILD)
