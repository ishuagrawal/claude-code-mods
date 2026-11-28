# The working face

`hooks/face.ts` is baked from the Grok Bot app's own face engine, not drawn by hand. To rebuild it (for example after a Grok Bot update), with the app installed:

```bash
W=$(mktemp -d)
python3 -I tools/face/extract.py "/Applications/Grok Bot.app/Contents/Resources/app.asar" "$W"
node tools/face/bake.mjs "$W/common.mjs" "$W/frames.json" working 7
python3 -I tools/face/loop.py "$W/frames.json" "$W/loop.json"
python3 -I tools/face/write.py "$W/loop.json" hooks/face.ts
python3 -I tools/face/steady.py hooks/face.ts
```

`extract.py` copies the app's face engine out of its `app.asar` without changing it. `bake.mjs` plays the engine's `working` state (its Working_A–F clips) and records the body and eye outlines ten times a second, each eye resampled to 14 points. `loop.py` picks the stretch between two clip changes whose end pose best matches its start, so the loop has no seam. `write.py` writes the keyframes into `hooks/face.ts`. `steady.py` then holds the body still at the centre and moves the eyes with it, so the face never hops out of a small slot beside text.
