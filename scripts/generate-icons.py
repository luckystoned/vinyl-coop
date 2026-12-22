#!/usr/bin/env python3
"""Genera icon-192.png y icon-512.png usando solo stdlib de Python (struct + zlib)."""
import struct, zlib, math

def png_chunk(tag, data):
    c = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', c)

def write_png(filename, size):
    rows = []
    half = size / 2
    for y in range(size):
        row = bytearray()
        for x in range(size):
            dx, dy = x - half, y - half
            dist = math.sqrt(dx*dx + dy*dy)
            scale = size / 512

            # Color base: transparente
            r, g, b, a = 0, 0, 0, 0

            # Fondo redondeado (radio 80 * scale)
            corner_r = 80 * scale
            in_rect = (corner_r <= x <= size - corner_r and 0 <= y <= size) or \
                       (corner_r <= y <= size - corner_r and 0 <= x <= size)
            # check corners
            corners = [(corner_r, corner_r), (size-corner_r, corner_r),
                       (corner_r, size-corner_r), (size-corner_r, size-corner_r)]
            in_corner_circle = any(math.sqrt((x-cx)**2+(y-cy)**2) <= corner_r for cx,cy in corners)
            in_bg = in_rect or in_corner_circle

            if in_bg:
                r, g, b, a = 9, 10, 15, 255  # #090a0f

            # Vinilo exterior
            if dist < 200 * scale:
                r, g, b, a = 19, 23, 34, 255  # #131722

            # Surco exterior (150*scale ± 9)
            if 141*scale < dist < 159*scale:
                r, g, b, a = 28, 32, 48, 255

            # Surco interior (100*scale ± 7)
            if 93*scale < dist < 107*scale:
                r, g, b, a = 28, 32, 48, 255

            # Etiqueta cyan
            if dist < 60 * scale:
                r, g, b, a = 0, 229, 255, 255  # #00e5ff

            # Agujero central
            if dist < 22 * scale:
                r, g, b, a = 9, 10, 15, 255  # #090a0f

            row += bytes([r, g, b, a])
        rows.append(bytes([0]) + row)  # filter byte

    raw = zlib.compress(b''.join(rows), 9)
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)  # RGB — wait, need RGBA
    # RGBA: bit depth 8, color type 6
    ihdr = struct.pack('>II', size, size) + bytes([8, 6, 0, 0, 0])

    sig = b'\x89PNG\r\n\x1a\n'
    out = sig
    out += png_chunk(b'IHDR', ihdr)
    out += png_chunk(b'IDAT', raw)
    out += png_chunk(b'IEND', b'')
    with open(filename, 'wb') as f:
        f.write(out)
    print(f'✅ {filename} ({size}x{size})')

write_png('public/icon-192.png', 192)
write_png('public/icon-512.png', 512)
