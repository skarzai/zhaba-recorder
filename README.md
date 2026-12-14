# Zhaba Zabān Recorder

**A phone-first web app for recording native speakers, to build the audio library for a language-learning app.**

Zhaba Zabān teaches everyday Pashto, Dari and Emirati Arabic. Its lessons need real voices, so this recorder lets a native speaker work through every phrase on their own phone and send the clips back, one unit at a time.

## What it does

- **Three languages, 218 phrases each,** in 20 units: greetings, family, numbers, food and tea, directions, shopping, feelings and more. Each phrase shows the English, the native script (right to left) and a romanised pronunciation, with a usage tip where it helps.
- **Record, listen, keep.** Each clip is capped at 15 seconds. The speaker plays it back and keeps it or tries again.
- **Nothing is lost.** Kept clips are saved on the phone in IndexedDB, with persistent storage requested, so closing the page doesn't lose work.
- **Send a unit in one tap.** The app zips the unit's clips in the browser and opens the phone's share sheet. The zip is built ahead of time, because Safari only opens the share sheet if sharing starts right away on the tap.
- **No server, no build step, no dependencies.** Plain HTML, CSS and JavaScript modules, including a small hand-written ZIP writer.

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css` | The page and its styles |
| `app.js` | Language picker, units, recording, playback and sending |
| `store.js` | IndexedDB storage for kept clips |
| `zip.js` | A minimal ZIP writer |
| `phrases.json` | All phrases for Pashto, Dari and Emirati Arabic |

## Run it

Serve the folder over HTTPS or on localhost (the microphone needs a secure context), then open `index.html?lang=p` for Pashto, `?lang=d` for Dari or `?lang=e` for Emirati Arabic.

```bash
python3 -m http.server 8000
```

`JavaScript` `MediaRecorder` `IndexedDB` `Web Share API`
