import { makeZip } from './zip.js';
import { saveClip, getClip, listIds } from './store.js';

const LANGS = {
  p: { name: 'Pashto', who: 'Kandahari Pashto', attr: 'ps' },
  d: { name: 'Dari', who: 'Afghan Dari', attr: 'fa-AF' },
  e: { name: 'Emirati', who: 'Emirati Arabic', attr: 'ar-AE' },
};
const MAX_SECONDS = 15;
const app = document.getElementById('app');
const lang = new URLSearchParams(location.search).get('lang');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let units = [], kept = new Set();
let stream = null, micError = '';
let view = { unit: -1, i: 0 };
let take = null;           // { blob, url } recorded but not kept yet
let recorder = null, recTimer = 0;
let player = new Audio();
let ready = null;          // { unit, file } zip for the open unit, built ahead so Send can share without waiting
let saving = false, zipGen = 0;
const SENT_KEY = 'zz-sent-' + lang;
const sentUnits = () => { try { return JSON.parse(localStorage.getItem(SENT_KEY) || '{}'); } catch (e) { return {}; } };
const markSent = (id, n) => { try { localStorage.setItem(SENT_KEY, JSON.stringify({ ...sentUnits(), [id]: n })); } catch (e) {} };

const extFor = type => /mp4|aac|m4a/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm';
const keptIn = u => u.items.filter(it => kept.has(it.id)).length;

async function start() {
  if (!LANGS[lang]) return chooser();
  document.getElementById('langTag').hidden = false;
  document.getElementById('langTag').textContent = LANGS[lang].name;
  const data = await fetch('phrases.json').then(r => r.json());
  units = data[lang];
  kept = new Set(await listIds(lang));
  unitList();
}

function chooser() {
  app.innerHTML = `<h1>Record the phrases</h1>
    <p class="muted">Pick the language you speak. Each one has its own link.</p>
    <div class="list">${Object.entries(LANGS).map(([k, L]) =>
      `<a class="row big-link" href="?lang=${k}"><b>${L.name}</b><span class="count">${L.who}</span></a>`).join('')}</div>`;
}

function unitList() {
  stopPlayback();
  const total = units.reduce((a, u) => a + u.items.length, 0), keptTotal = units.reduce((a, u) => a + keptIn(u), 0);
  app.innerHTML = `<h1>${LANGS[lang].name}</h1>
    <p class="muted">${keptTotal} of ${total} phrases recorded. Send each unit as soon as you finish it.</p>
    <div class="bar"><i style="width:${(keptTotal / total * 100).toFixed(1)}%"></i></div>
    <div class="list">${units.map((u, k) => {
      const n = keptIn(u), sent = sentUnits()[u.id];
      return `<button class="row ${n === u.items.length ? 'done' : ''}" data-u="${k}"><b>${k + 1}. ${esc(u.title)}</b><span class="count">${sent ? `Sent ${sent} · ` : ''}${n} / ${u.items.length}</span></button>`;
    }).join('')}</div>`;
  app.querySelectorAll('[data-u]').forEach(b => b.onclick = () => openUnit(+b.dataset.u));
}

function openUnit(k) {
  const u = units[k];
  const first = u.items.findIndex(it => !kept.has(it.id));
  view = { unit: k, i: first < 0 ? 0 : first };
  phrase();
}

async function phrase() {
  stopPlayback(); clearTake();
  const u = units[view.unit], it = u.items[view.i], n = keptIn(u), has = kept.has(it.id);
  app.innerHTML = `
    <div class="eyebrow">Unit ${view.unit + 1} · ${esc(u.title)} · ${view.i + 1} of ${u.items.length}</div>
    <div class="bar"><i style="width:${(n / u.items.length * 100).toFixed(1)}%"></i></div>
    ${view.i === 0 && !n ? `<p class="note">Read each phrase the way you say it at home. Quiet room, phone about 20 cm away.</p>` : ''}
    ${micError ? `<p class="note err">${esc(micError)}</p>` : ''}
    <div class="card">
      <div class="en">${esc(it.en)}</div>
      <div class="script" dir="rtl" lang="${LANGS[lang].attr}">${esc(it.script)}</div>
      <div class="rom">${esc(it.rom)}</div>
      ${it.tip ? `<div class="tip">${esc(it.tip)}</div>` : ''}
    </div>
    <div class="state ${has ? 'kept' : ''}" id="state">${has ? '✓ Recorded' : ''}</div>
    <div class="controls">
      <button class="btn rec-btn primary" id="rec" ${micError ? 'disabled' : ''}>${has ? 'Record again' : 'Record'}</button>
      <button class="btn" id="play" ${has ? '' : 'disabled'}>▶ Play</button>
      <button class="btn" id="redo" disabled>↻ Redo</button>
      <button class="btn go wide" id="keep" disabled>✓ Keep → next</button>
    </div>
    <div class="nav">
      <button class="btn" id="prev" ${view.i === 0 ? 'disabled' : ''}>← Back</button>
      <button class="btn" id="units">All units</button>
      <button class="btn" id="next" ${view.i === u.items.length - 1 ? 'disabled' : ''}>Skip →</button>
    </div>
    <div class="send"><button class="btn wide primary" id="send" ${n ? '' : 'disabled'} style="width:100%">Send unit ${view.unit + 1} (${n} clip${n === 1 ? '' : 's'})</button><p class="note" id="sendNote" hidden></p></div>`;
  prepareZip(view.unit);
  const $ = id => document.getElementById(id);
  $('rec').onclick = toggleRecord;
  $('play').onclick = async () => play(take ? take.blob : await getClip(lang, it.id));
  $('redo').onclick = () => { clearTake(); setState(has ? '✓ Recorded' : '', has ? 'kept' : ''); buttons(); };
  $('keep').onclick = keep;
  $('prev').onclick = () => { view.i--; phrase(); };
  $('next').onclick = () => { view.i++; phrase(); };
  $('units').onclick = unitList;
  $('send').onclick = sendUnit;
}

function setState(text, cls = '') { const s = document.getElementById('state'); s.textContent = text; s.className = 'state ' + cls; }
function buttons() {
  const it = units[view.unit].items[view.i], has = kept.has(it.id), $ = id => document.getElementById(id);
  $('rec').textContent = recorder ? 'Stop' : take ? 'Record again' : has ? 'Record again' : 'Record';
  $('rec').classList.toggle('on', !!recorder);
  $('play').disabled = !!recorder || !(take || has);
  $('redo').disabled = !!recorder || !take;
  $('keep').disabled = !!recorder || !take;
  for (const id of ['prev', 'next', 'units', 'send']) $(id).disabled = !!recorder || (id === 'prev' && view.i === 0) || (id === 'next' && view.i === units[view.unit].items.length - 1) || (id === 'send' && !keptIn(units[view.unit]));
}

async function toggleRecord() {
  if (recorder) { if (recorder.state === 'recording') recorder.stop(); return; }
  stopPlayback();
  const track = stream && stream.getAudioTracks()[0];
  if (!track || track.readyState !== 'live' || track.muted) stream = null;
  if (!stream) {
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) {
      micError = e && e.name === 'NotAllowedError'
        ? 'Microphone is blocked. Allow it for this page in your browser settings, then reload.'
        : 'No microphone available. Try Safari on iPhone or Chrome on Android.';
      return phrase();
    }
    stream.getAudioTracks().forEach(t => t.addEventListener('ended', () => { stream = null; }));
  }
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  let r;
  const chunks = [];
  try { r = new MediaRecorder(stream, type ? { mimeType: type } : undefined); }
  catch (e) { micError = 'This browser can\'t record audio. Open the link in Safari (iPhone) or Chrome (Android).'; return phrase(); }
  r.ondataavailable = e => e.data.size && chunks.push(e.data);
  r.onstop = () => {
    clearTimeout(recTimer); recorder = null;
    const blob = new Blob(chunks, { type: r.mimeType || type || 'audio/webm' });
    if (!blob.size) { setState('Nothing was recorded. Tap Record and try again.', 'rec'); return buttons(); }
    take = { blob };
    setState('Listen back, then keep it or redo.');
    buttons();
    play(blob);
  };
  try { r.start(); }
  catch (e) { stream = null; setState('The microphone stopped. Tap Record again.', 'rec'); return buttons(); }
  recorder = r;
  recTimer = setTimeout(() => r.state === 'recording' && r.stop(), MAX_SECONDS * 1000);
  setState('● Recording… tap Stop when done', 'rec'); buttons();
}

async function keep() {
  if (!take || saving) return;
  const u = units[view.unit], it = u.items[view.i], blob = take.blob;
  saving = true; document.getElementById('keep').disabled = true;
  try { await saveClip(lang, it.id, blob); }
  catch (e) { saving = false; setState('Couldn\'t save this clip (phone storage full?). Send what you have, then try again.', 'rec'); return buttons(); }
  saving = false;
  if (!kept.size && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  kept.add(it.id); clearTake(); ready = null; zipGen++;
  const next = u.items.findIndex((x, j) => j > view.i && !kept.has(x.id));
  if (next >= 0) { view.i = next; return phrase(); }
  if (view.i < u.items.length - 1) { view.i++; return phrase(); }
  done(u);
}

function done(u) {
  const n = keptIn(u);
  app.innerHTML = `<h2>Unit ${view.unit + 1} done</h2>
    <p class="muted">${n} of ${u.items.length} phrases recorded in ${esc(u.title)}.</p>
    <button class="btn primary wide" id="send" style="width:100%">Send unit ${view.unit + 1} to Safee</button><p class="note" id="sendNote" hidden></p>
    <div class="nav"><button class="btn" id="units">All units</button>${view.unit < units.length - 1 ? '<button class="btn go" id="nextu">Next unit →</button>' : ''}</div>`;
  document.getElementById('send').onclick = sendUnit;
  document.getElementById('units').onclick = unitList;
  prepareZip(view.unit);
  const nu = document.getElementById('nextu'); if (nu) nu.onclick = () => openUnit(view.unit + 1);
}

// Builds the open unit's zip ahead of time: Safari only opens the share sheet if share() runs right away on the tap.
async function prepareZip(k) {
  const gen = ++zipGen, u = units[k], files = [];
  for (const it of u.items) {
    const b = kept.has(it.id) && await getClip(lang, it.id);
    if (b) files.push({ name: `${lang}/${it.id}.${extFor(b.type)}`, data: new Uint8Array(await b.arrayBuffer()) });
  }
  if (gen !== zipGen) return ready;
  if (!files.length) { ready = null; return null; }
  const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const file = new File([makeZip(files)], `zhaba-${lang}-${u.id}-${stamp}.zip`, { type: 'application/zip' });
  ready = { unit: k, file, count: files.length };
  return ready;
}

function sendUnit() {
  const u = units[view.unit], note = document.getElementById('sendNote');
  const done = n => markSent(u.id, n);
  if (!ready || ready.unit !== view.unit) {
    note.hidden = false; note.textContent = 'Getting the clips ready… tap Send again in a second.';
    prepareZip(view.unit).then(() => { note.textContent = 'Ready. Tap Send again.'; });
    return;
  }
  const { file, count } = ready;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: file.name }).then(() => { done(count); note.hidden = false; note.textContent = 'Sent. Thank you!'; })
      .catch(e => { if (!e || e.name !== 'AbortError') download(file, note, done, count); });
    return;
  }
  download(file, note, done, count);
}

function download(file, note, done, count) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  done(count);
  note.hidden = false;
  note.textContent = `Saved as ${file.name} in your Downloads. Send that file to Safee on WhatsApp or by email.`;
}

function play(blob) {
  if (!blob) return;
  stopPlayback();
  player = new Audio(URL.createObjectURL(blob));
  player.play().catch(() => {});
}
function stopPlayback() { try { player.pause(); } catch (e) {} }
function clearTake() { take = null; }

start().catch(e => { app.innerHTML = `<p class="note err">Couldn't load the phrases. Check your connection and reload.</p>`; console.error(e); });
