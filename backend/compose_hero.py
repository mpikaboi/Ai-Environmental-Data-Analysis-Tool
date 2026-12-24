"""
Builds one landing-page background from three images:
  - the Earth image at the top (hero-earth.jpg)
  - the seedlings photo and the sprout photo, blended into a soil band at the bottom

Run from backend\:
  .venv\Scripts\python compose_hero.py "C:\path\earth.jpg" "C:\path\seedlings.jpg" "C:\path\sprout.jpg"
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None  # trusted local files; they are resized straight away

WIDTH = 1920
HEIGHT = 1080
BAND = 560  # height of the soil band at the bottom

OUTPUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "welcome" / "hero-composite.jpg"


def cover(image: Image.Image, width: int, height: int) -> Image.Image:
    return ImageOps.fit(image.convert("RGB"), (width, height), Image.LANCZOS, centering=(0.5, 0.5))


def smoothstep(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def build(earth_path: Path, seedlings_path: Path, sprout_path: Path, output: Path) -> None:
    earth = cover(Image.open(earth_path), WIDTH, HEIGHT)
    seedlings = cover(Image.open(seedlings_path), WIDTH, BAND)
    sprout = cover(Image.open(sprout_path), WIDTH, BAND)

    # 1. Blend the two soil photos side by side: seedlings on the left, sprout on the right,
    #    with a soft crossfade across the middle.
    across = np.linspace(0.0, 1.0, WIDTH)
    horizontal = smoothstep((across - 0.40) / 0.20)
    mask_h = Image.fromarray((np.tile(horizontal, (BAND, 1)) * 255).astype(np.uint8), "L")
    band = Image.composite(sprout, seedlings, mask_h)

    # 2. Fade the band into the Earth above it: transparent at the top of the band, solid at the bottom.
    down = np.linspace(0.0, 1.0, BAND)
    vertical = smoothstep(down / 0.85)
    alpha = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    alpha[HEIGHT - BAND :, :] = np.tile(vertical[:, None], (1, WIDTH))
    mask_full = Image.fromarray((alpha * 255).astype(np.uint8), "L")

    band_layer = Image.new("RGB", (WIDTH, HEIGHT), (5, 11, 7))
    band_layer.paste(band, (0, HEIGHT - BAND))

    composed = Image.composite(band_layer, earth, mask_full)

    # 3. Darken the lower part so white text stays readable.
    shade = np.linspace(0.0, 0.55, HEIGHT)
    shade = np.clip((np.linspace(0.0, 1.0, HEIGHT) - 0.35) / 0.65, 0.0, 1.0) * 0.55
    dark = Image.new("RGB", (WIDTH, HEIGHT), (5, 11, 7))
    dark_mask = Image.fromarray((np.tile(shade[:, None], (1, WIDTH)) * 255).astype(np.uint8), "L")
    composed = Image.composite(dark, composed, dark_mask)

    output.parent.mkdir(parents=True, exist_ok=True)
    composed.save(output, format="JPEG", quality=80, optimize=True, progressive=True)
    print(f"Saved {output} ({output.stat().st_size / 1e3:.0f} KB)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Compose the landing-page background.")
    parser.add_argument("earth", type=Path, help="Earth image (for example frontend\\public\\welcome\\hero-earth.jpg)")
    parser.add_argument("seedlings", type=Path, help="Seedlings photo (plant-growing-from-soil or the dark seedlings image)")
    parser.add_argument("sprout", type=Path, help="Cracked-soil sprout photo")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()

    build(args.earth, args.seedlings, args.sprout, args.output)


if __name__ == "__main__":
    main()