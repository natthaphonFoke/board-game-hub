#!/usr/bin/env python3
"""Generate a clean multi-size Windows .ico (16, 32, 48, 256px) for Board Game Hub."""
import struct
import zlib
import sys
from pathlib import Path


def make_png(size: int) -> bytes:
    # Dark rounded tile (#111827) with warm amber-gold inner die (#f59e0b) and 5 pips (#0f172a)
    raw = bytearray()
    cx = (size - 1) / 2.0
    r_outer = size * 0.44
    r_inner = size * 0.34
    pip_r = max(1.1, size * 0.055)
    pips = [
        (0.50, 0.50),
        (0.35, 0.35),
        (0.65, 0.35),
        (0.35, 0.65),
        (0.65, 0.65),
    ]

    def in_rounded_box(px: float, py: float, half: float, corner: float) -> bool:
        dx = max(abs(px - cx) - (half - corner), 0.0)
        dy = max(abs(py - cx) - (half - corner), 0.0)
        return (dx * dx + dy * dy) <= corner * corner

    for y in range(size):
        raw.append(0)  # PNG filter type 0
        for x in range(size):
            if not in_rounded_box(x, y, r_outer, size * 0.14):
                raw.extend((0, 0, 0, 0))
                continue
            if in_rounded_box(x, y, r_inner, size * 0.10):
                # Gradient amber gold
                t = y / max(1, size - 1)
                r = int(251 - 34 * t)
                g = int(191 - 72 * t)
                b = int(36 - 30 * t)
                a = 255
                for px_f, py_f in pips:
                    dx = x - (px_f * (size - 1))
                    dy = y - (py_f * (size - 1))
                    if dx * dx + dy * dy <= pip_r * pip_r:
                        r, g, b = 15, 23, 42
                        break
                raw.extend((r, g, b, a))
            else:
                raw.extend((17, 24, 39, 255))

    def chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def write_ico(out_path: Path) -> None:
    sizes = [16, 32, 48, 256]
    pngs = [(s, make_png(s)) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries = bytearray()
    payload = bytearray()
    for s, data in pngs:
        dim = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    out_path.write_bytes(header + bytes(entries) + bytes(payload))


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "app.ico"
    write_ico(target)
    print(f"Generated icon: {target} ({target.stat().st_size} bytes)")
