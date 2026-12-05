# Deduplicate the inlined font faces: Inter and JetBrains Mono are variable
# fonts, so every weight points at the same file.  One face per family with a
# weight range is enough.
import base64, hashlib, os, re, urllib.request

UA = ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/124.0.0.0 Safari/537.36')
OUT_DIR = '/workspace/app/public/fonts'
URL = ('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800'
       '&family=JetBrains+Mono:wght@400;500;600&display=swap')


def grab(block, key):
    i = block.find(key)
    if i < 0:
        return ''
    i = block.find(':', i)
    j = block.find(';', i)
    return block[i + 1:j].strip()


def url_of(block):
    i = block.find('url(')
    j = block.find(')', i)
    return block[i + 4:j].strip()


req = urllib.request.Request(URL, headers={'User-Agent': UA})
css = urllib.request.urlopen(req, timeout=40).read().decode('utf-8')
blocks = [b for b in re.findall(r'@font-face\s*\{[^}]*\}', css)
          if 'U+0000-00FF' in grab(b, 'unicode-range')]
print('latin blocks:', len(blocks))

families = {}
for b in blocks:
    fam = re.search("font-family:\s*'([^']+)'", b).group(1)
    wgt = grab(b, 'font-weight') or '400'
    url = url_of(b)
    r2 = urllib.request.Request(url, headers={'User-Agent': UA})
    data = urllib.request.urlopen(r2, timeout=40).read()
    key = hashlib.sha256(data).hexdigest()
    families.setdefault(fam, {})[key] = (data, sorted(set(wgt.split())))

out = []
for fam, faces in families.items():
    weights = sorted({w for _, (_, ws) in faces.items() for w in ws}, key=int)
    for key, (data, ws) in faces.items():
        if len(faces) > 1 and len(ws) < len(weights):
            continue
        rng = ' '.join(weights) if len(weights) > 1 else weights[0]
        out.append("@font-face{font-family:'%s';font-style:normal;font-weight:%s;"
                   "font-display:swap;src:url(data:font/woff2;base64,%s) format('woff2')}"
                   % (fam, rng, base64.b64encode(data).decode('ascii')))

header = ('/* Inter and JetBrains Mono (latin subset) inlined as woff2 data URIs, so the\n'
          '   published site loads no font - or any other asset - from a third party. */\n')
path = os.path.join(OUT_DIR, 'fonts.css')
with open(path, 'w', encoding='utf-8') as f:
    f.write(header + '\n'.join(out) + '\n')
for fam, faces in families.items():
    print(' ', fam, 'unique files:', len(faces), 'weights:', sorted({w for _, (_, ws) in faces.items() for w in ws}))
print('faces written:', len(out), '| fonts.css: %.1f KB' % (os.path.getsize(path) / 1024))
