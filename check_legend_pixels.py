import sys, collections

def read_png(path):
    import zlib, struct
    with open(path, 'rb') as f:
        data = f.read()
    pos, idat, w, h, ctype = 8, b'', 0, 0, 0
    while pos < len(data):
        ln = struct.unpack('>I', data[pos:pos+4])[0]
        typ = data[pos+4:pos+8]
        chunk = data[pos+8:pos+8+ln]
        if typ == b'IHDR':
            w, h, _, ctype = struct.unpack('>IIBB', chunk[:10])
        elif typ == b'IDAT':
            idat += chunk
        pos += 12 + ln
    raw = zlib.decompress(idat)
    nch = {0:1, 2:3, 3:1, 4:2, 6:4}[ctype]
    stride = w * nch
    out = bytearray()
    prev = bytearray(stride)
    p = 0
    for _ in range(h):
        f = raw[p]; p += 1
        line = bytearray(raw[p:p+stride]); p += stride
        if f == 1:
            for i in range(nch, stride): line[i] = (line[i] + line[i-nch]) & 255
        elif f == 2:
            for i in range(stride): line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i-nch] if i >= nch else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i-nch] if i >= nch else 0
                c = prev[i-nch] if i >= nch else 0
                b = prev[i]
                pa, pb, pc = abs(b-c), abs(a-c), abs(a+b-2*c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        out += line
        prev = line
    return w, h, nch, bytes(out)

def px_at(px, nch, w, x, y):
    i = (y * w + x) * nch
    return (px[i], px[i+1], px[i+2])

def blend(fg, bg, a):
    return tuple(int(fg[k]*a + bg[k]*(1-a)) for k in range(3))

TARGETS = [
    ('散射槍 藍', (79, 214, 255)),
    ('連射槍 綠', (142, 227, 74)),
    ('穿甲彈 橘', (255, 159, 28)),
    ('散彈槍 粉', (255, 79, 139)),
    ('護盾   金', (255, 210, 63)),
]

# usage: check_legend_pixels.py <png> <scale> <x1,y1> <x2,y2> ...
path = sys.argv[1]
scale = float(sys.argv[2])
w, h, nch, px = read_png(path)
print(f'=== {path} ({w}x{h}) scale={scale} ===')
for arg in sys.argv[3:]:
    name, coords = arg.split('=')
    (x, y) = [int(v) for v in coords.split(',')]
    sx, sy = int(x*scale), int(y*scale)
    # average a 3x3 patch at the swatch centre
    acc = [0, 0, 0]; n = 0
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            xx, yy = sx+dx, sy+dy
            if 0 <= xx < w and 0 <= yy < h:
                c = px_at(px, nch, w, xx, yy)
                acc = [acc[k]+c[k] for k in range(3)]
                n += 1
    got = tuple(a//n for a in acc)
    print(f'  {name}: pixel={got}')
