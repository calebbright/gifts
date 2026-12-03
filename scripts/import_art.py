#!/usr/bin/env python3
"""Import theme images into the present list database.

Usage:
  python3 scripts/import_art.py header path/to/header.png
  python3 scripts/import_art.py card-3 path/to/card.jpg --panel "#165a43"
  python3 scripts/import_art.py inside path/to/inside.jpg
  python3 scripts/import_art.py --remove card-3
Add --local to write to the local dev database instead of the live one.
Live writes use the CLOUDFLARE_API_TOKEN environment variable (a Bright Co token with D1 Edit). In a Claude Code
session the proxy adds the token, so the variable is not needed there.

Images are centre-cropped and resized to the slot size, saved as JPEG.
"""
import argparse, base64, io, json, os, subprocess, sys, time, urllib.request
from PIL import Image, ImageOps

SIZES = {'header': (3200, 680), 'inside': (1200, 1600), **{f'card-{i}': (1200, 880) for i in range(1, 11)}}
PANELS = ['#c8102e', '#a50d25', '#165a43', '#0f3d2e', '#14213d', '#1aa3e0', '#d4a537', '#fbe5e8']
ACCOUNT = '4720a0f8c12a2eedd510a9d67c733bd3'
DB_ID = '29eb3d0a-9395-4d83-97e1-ab9e318c7983'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def encode(path, size):
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
    im = ImageOps.fit(im, size, Image.LANCZOS, centering=(0.5, 0.5))
    for q in (88, 80, 70, 60, 50):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=q, optimize=True, progressive=True)
        b64 = base64.b64encode(buf.getvalue()).decode()
        if len(b64) < 1_800_000:
            return b64, q
    sys.exit('Image too detailed to store, even at low quality.')


def remote(sql, params=()):
    req = urllib.request.Request(
        f'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{DB_ID}/query',
        data=json.dumps({'sql': sql, 'params': list(params)}).encode(),
        headers={'content-type': 'application/json',
                 'authorization': 'Bearer ' + os.environ.get('CLOUDFLARE_API_TOKEN', 'proxy-injected')}, method='POST')
    with urllib.request.urlopen(req, timeout=120) as r:
        out = json.load(r)
    if not out.get('success'):
        sys.exit(f'Database error: {out.get("errors")}')


def local(sql):
    subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'gift-list', '--local', '--command', sql],
                   cwd=ROOT, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def q(v):
    return 'NULL' if v is None else "'" + str(v).replace("'", "''") + "'"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('slot', nargs='?')
    ap.add_argument('file', nargs='?')
    ap.add_argument('--panel')
    ap.add_argument('--remove')
    ap.add_argument('--local', action='store_true')
    a = ap.parse_args()

    run = (lambda sql, p=(): local(sql)) if a.local else remote
    if a.remove:
        run(f'DELETE FROM art WHERE slot = {q(a.remove)}')
        print(f'Removed {a.remove}')
        return
    if a.slot not in SIZES or not a.file:
        sys.exit(f'Slot must be one of: {", ".join(SIZES)}, followed by an image file.')
    if a.panel and a.panel.lower() not in PANELS:
        sys.exit(f'Panel colour must be one of: {", ".join(PANELS)}')

    b64, quality = encode(a.file, SIZES[a.slot])
    tmp = 'tmp-' + a.slot
    ts = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())
    admin = '(SELECT id FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1)'
    chunk = 90_000 if a.local else 700_000
    parts = [b64[i:i + chunk] for i in range(0, len(b64), chunk)]

    run(f'DELETE FROM art WHERE slot = {q(tmp)}')
    for i, part in enumerate(parts):
        if a.local:
            sql = (f"INSERT INTO art (slot, mime, data, panel, updated_at, updated_by) VALUES ({q(tmp)}, 'image/jpeg', {q(part)}, NULL, {q(ts)}, {admin})"
                   if i == 0 else f'UPDATE art SET data = data || {q(part)} WHERE slot = {q(tmp)}')
            run(sql)
        else:
            if i == 0:
                run(f"INSERT INTO art (slot, mime, data, panel, updated_at, updated_by) VALUES (?, 'image/jpeg', ?, NULL, ?, {admin})", (tmp, part, ts))
            else:
                run('UPDATE art SET data = data || ? WHERE slot = ?', (part, tmp))
        print(f'  uploaded part {i + 1} of {len(parts)}')
    # Keep the old panel colour unless a new one is given, then swap the new image in.
    panel = q(a.panel.lower()) if a.panel else f'(SELECT panel FROM art WHERE slot = {q(a.slot)})'
    run(f'UPDATE art SET panel = {panel} WHERE slot = {q(tmp)}')
    run(f'DELETE FROM art WHERE slot = {q(a.slot)}')
    run(f'UPDATE art SET slot = {q(a.slot)} WHERE slot = {q(tmp)}')
    print(f'Saved {a.slot}: {SIZES[a.slot][0]}x{SIZES[a.slot][1]} JPEG, quality {quality}, {len(b64) * 3 // 4 // 1024} KB')


if __name__ == '__main__':
    main()
