"""Ubah PNG menjadi BMP 256 warna (8-bit) untuk gambar UI installer WiX.

Windows Installer hanya menampilkan kontrol Bitmap yang berformat 16 atau 256
warna, jadi gambar WiX selalu dilewatkan ke palet 256 warna di sini.

Pemakaian: python bmp256.py <input.png> <output.bmp> [jumlah_warna]
"""

import sys

from PIL import Image


def main() -> int:
    if len(sys.argv) < 3:
        print("pemakaian: bmp256.py <input.png> <output.bmp> [warna]", file=sys.stderr)
        return 2
    source, target = sys.argv[1], sys.argv[2]
    colors = int(sys.argv[3]) if len(sys.argv) > 3 else 256
    image = Image.open(source).convert("RGB")
    quantized = image.quantize(colors=min(colors, 256), method=Image.Quantize.MEDIANCUT)
    quantized.save(target, format="BMP")
    print(f"{target}: {image.width}x{image.height} {len(quantized.getpalette()) // 3} warna")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
