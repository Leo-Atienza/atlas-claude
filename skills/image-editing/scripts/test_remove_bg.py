# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "pillow-heif", "numpy"]
# ///
"""Check for --remove-bg-solid (ATLAS addition, v10.22). Run: uv run test_remove_bg.py"""
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

from image_edit import build_parser, process_image, remove_solid_background


def ring_logo() -> Image.Image:
    img = Image.new("RGB", (160, 100), "white")
    ImageDraw.Draw(img).ellipse((40, 10, 120, 90), outline="black", width=10)
    return img


def main() -> None:
    out = remove_solid_background(ring_logo())
    assert out.getpixel((0, 0))[3] == 0, "corner should be cleared"
    assert out.getpixel((10, 50))[3] == 0, "open background should be cleared"
    assert out.getpixel((45, 50))[3] == 255, "the ring itself stays"
    assert out.getpixel((80, 50)) == (255, 255, 255, 255), "white inside the ring stays opaque"

    try:
        remove_solid_background(Image.linear_gradient("L").convert("RGB"))
        raise AssertionError("a gradient background should be refused")
    except ValueError:
        pass

    with tempfile.TemporaryDirectory() as tmp:
        jpg = Path(tmp) / "logo.jpg"
        ring_logo().save(jpg, quality=90)
        res = process_image(jpg, build_parser().parse_args([str(jpg), "--remove-bg-solid"]))
        assert res["status"] == "complete" and res["outputPath"].endswith(".png"), res
        assert Image.open(res["outputPath"]).getpixel((0, 0))[3] == 0, "JPEG input saved as transparent PNG"
        bad_out = Path(tmp) / "x.jpg"
        bad = build_parser().parse_args([str(jpg), "--remove-bg-solid", "-o", str(bad_out)])
        assert process_image(jpg, bad, bad_out)["code"] == "ALPHA_LOST", "JPEG output refused"
    print("remove-bg-solid: all checks pass")


if __name__ == "__main__":
    main()
