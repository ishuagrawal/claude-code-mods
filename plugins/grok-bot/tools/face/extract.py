"""Copies the Grok Bot app's face engine out of its app.asar (read only) into a work folder.

    python3 -I extract.py "/Applications/Grok Bot.app/Contents/Resources/app.asar" <work dir>

Writes <work>/runtime.mjs and <work>/common.mjs: the app's index.eager-common chunk,
which holds the face controller, its clips and its SVG renderer, with an export line
added for the parts the bake reads.
"""
import json, os, re, struct, sys

asar, work = sys.argv[1], sys.argv[2]
os.makedirs(work, exist_ok=True)
with open(asar, 'rb') as f:
    f.read(12)
    size = struct.unpack('<I', f.read(4))[0]
    header = json.loads(f.read(size))
base = 8 + struct.unpack('<I', open(asar, 'rb').read(8)[4:8])[0]

def files(node, path=''):
    for name, entry in node.get('files', {}).items():
        full = f'{path}/{name}'
        if 'files' in entry:
            yield from files(entry, full)
        else:
            yield full, entry

def read(entry):
    with open(asar, 'rb') as f:
        f.seek(base + int(entry['offset']))
        return f.read(entry['size']).decode('utf-8')

found = {p: e for p, e in files(header) if p.startswith('/dist/renderer/assets/')}
common = next(p for p in found if re.search(r'/index\.eager-common-[\w-]+\.js$', p))
runtime = next(p for p in found if re.search(r'/chunk-rolldown-runtime-[\w-]+\.js$', p))
text = read(found[common])
runtime_name = os.path.basename(runtime)
text = text.replace(f'"./{runtime_name}"', '"./runtime.mjs"')
# The clips, the state machine, the colors and the renderer the bake uses, under names of its own.
text += '\nexport { to as __clips, io as __states, uo as __machine, e_ as __look };\n'
open(os.path.join(work, 'common.mjs'), 'w').write(text)
open(os.path.join(work, 'runtime.mjs'), 'w').write(read(found[runtime]))
print('copied', common, 'and', runtime)
