(function () {
const api = window.AP_API, C = window.AP_CONFIG || {};
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hms = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return [h, m, x].map((v) => String(v).padStart(2, '0')).join(':'); };
const AV = '<svg width="30" height="34" viewBox="0 0 30 34" aria-hidden="true"><circle cx="15" cy="11" r="7" fill="#b8c2cc"/><path d="M2 34c0-8 6-13 13-13s13 5 13 13z" fill="#b8c2cc"/></svg>';
const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const OPEN = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 7.6-1.8" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const ICON = (c, t, sm) => `<span class="st ${c}${sm ? ' sm' : ''}" aria-hidden="true">${t ?? ''}</span>`;
const MSG = {
  OTP_WRONG: 'That OTP is not correct. Check the SMS and try again.', OTP_EXPIRED: 'This OTP has expired. Tap “Resend OTP”.',
  OTP_SEND: 'We could not send the OTP. Check the number and try again.', OTP_WAIT: 'Please wait a little before asking for another OTP.',
  BAD_UTR: 'Enter the 12-digit UPI reference (UTR) number from your payment app.', UTR_USED: 'This reference number has already been submitted.',
  TOO_MANY: 'Too many requests today. Please contact support.', ALREADY_UNLOCKED: 'Your account is already unlocked.',
  LOCKED: 'This paper is part of the full version.', BAD_NAME: 'Enter your name (2 to 60 letters).', NOT_FOUND: 'Not found.'
};
const msg = (e) => MSG[e && e.code] || 'Something went wrong. Check your internet connection and try again.';

let me = null, CAT = null, EXAM = null, view = 'boot', st = null, PAPER = null, IMG = {}, RESULT = null, tick = null, beat = null, flow = {};

/* ---------- shell ---------- */
function header(extra) {
  const user = me ? `<div class="user"><span><b>${esc(me.name || 'Student')}</b> · +${esc(String(me.phone || '').replace(/^\+/, ''))}</span>${me.admin ? '<a class="linkbtn" href="admin.html">Admin</a>' : ''}<button class="linkbtn" id="lo">Log out</button></div>` : '';
  return `<header class="hdr"><div class="brand">AttemptPro</div>${extra || user}</header>`;
}
function wireHeader() {
  const lo = document.getElementById('lo'); if (lo) lo.onclick = () => dialog('Log out?', '<p>You can log in again with an OTP.</p>', [['Cancel', null], ['Log out', logout, true]]);
  const dr = document.getElementById('dreset'); if (dr) dr.onclick = async () => { await api.demoReset(); location.reload(); };
}
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 3200); }
const modal = document.getElementById('modal');
function dialog(title, body, btns) {
  document.getElementById('mt').textContent = title; document.getElementById('mb').innerHTML = body;
  const f = document.getElementById('mf'); f.innerHTML = '';
  btns.forEach(([t, fn, blue]) => { const b = document.createElement('button'); b.className = 'btn' + (blue ? ' blue' : ''); b.textContent = t; b.onclick = () => { modal.hidden = true; fn && fn(); }; f.appendChild(b); });
  modal.hidden = false; f.querySelector('button')?.focus();
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && view !== 'kicked') modal.hidden = true; });
function go(v) { view = v; render(); scrollTo(0, 0); }

/* ---------- session guard: one device at a time ---------- */
function startBeat() {
  clearInterval(beat);
  beat = setInterval(check, 30000);
}
async function check() { if (me && !(await api.sessionOk())) kicked(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
async function guard(p) {
  try { return await p; }
  catch (e) { if (e.code === 'SESSION_REVOKED' || e.code === 'NOT_SIGNED_IN') { kicked(); throw e; } throw e; }
}
function kicked() {
  if (view === 'kicked') return;
  clearInterval(tick); clearInterval(beat); me = null; CAT = null; st = null;
  api.signOut(true); modal.hidden = true; view = 'kicked'; render();
}
async function logout() { clearInterval(tick); clearInterval(beat); await api.signOut(); me = null; CAT = null; st = null; flow = {}; go('login'); }

/* ---------- login ---------- */
function login() {
  const step = flow.step || 'phone';
  let body;
  if (view === 'kicked') {
    body = `<h1>You were logged out</h1><p>Your account was just used to log in on another device. AttemptPro allows one device at a time, so this one was signed out.</p><button class="btn blue" id="again">Log in again</button>`;
  } else if (step === 'phone') {
    body = `<h1>Log in or sign up</h1><p>Enter your mobile number. We'll send a 6-digit OTP by SMS.</p>
    <label for="ph" class="note">Mobile number</label><div class="phone"><span>+91</span><input id="ph" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="98765 43210" value="${esc(flow.phone || '')}"></div>
    <div class="err" id="er" role="alert"></div><button class="btn blue" id="send">Send OTP</button>
    <p class="note" style="margin-top:14px">The latest year's papers are free. One account can be logged in on one device at a time.</p>`;
  } else if (step === 'otp') {
    body = `<h1>Enter OTP</h1><p>Sent to +91 ${esc(flow.phone)}. <button class="linkbtn" id="chg">Change</button></p>
    <label for="otp" class="note">6-digit OTP</label><input id="otp" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
    <div class="err" id="er" role="alert"></div><button class="btn blue" id="ver">Verify and continue</button>
    <div class="row"><span id="rs"></span><button class="linkbtn" id="resend" hidden>Resend OTP</button></div>`;
  } else {
    body = `<h1>What's your name?</h1><p>It's shown on your test screen, as in the real exam.</p>
    <div class="field wide"><label for="nm">Full name</label><input id="nm" autocomplete="name" maxlength="60"></div>
    <div class="err" id="er" role="alert"></div><button class="btn blue" id="sv">Continue</button>`;
  }
  app.innerHTML = header(' ') + `<main class="auth">${body}</main>`;
  wireHeader();
  const er = document.getElementById('er');
  const busy = (b, on, t) => { b.disabled = on; b.textContent = t; };
  if (view === 'kicked') { document.getElementById('again').onclick = () => { flow = {}; go('login'); }; return; }
  if (step === 'phone') {
    const ph = document.getElementById('ph'), b = document.getElementById('send'); ph.focus();
    ph.oninput = () => { ph.value = ph.value.replace(/\D/g, '').slice(0, 10); };
    const send = async () => {
      if (!/^[46-9]\d{9}$/.test(ph.value)) { er.textContent = 'Enter a valid 10-digit Indian mobile number.'; return; }
      busy(b, true, 'Sending…'); er.textContent = '';
      try { await api.sendOtp(ph.value); flow = { step: 'otp', phone: ph.value, sentAt: Date.now() }; render(); }
      catch (e) { er.textContent = msg(e); busy(b, false, 'Send OTP'); }
    };
    b.onclick = send; ph.onkeydown = (e) => { if (e.key === 'Enter') send(); };
  } else if (step === 'otp') {
    const o = document.getElementById('otp'), b = document.getElementById('ver'), rs = document.getElementById('rs'), rb = document.getElementById('resend'); o.focus();
    const t = setInterval(() => { const left = 30 - Math.floor((Date.now() - flow.sentAt) / 1000); if (!document.body.contains(rs)) return clearInterval(t); if (left > 0) rs.textContent = `Resend OTP in ${left}s`; else { rs.textContent = "Didn't get it?"; rb.hidden = false; clearInterval(t); } }, 500);
    document.getElementById('chg').onclick = () => { flow.step = 'phone'; render(); };
    rb.onclick = async () => { rb.hidden = true; try { await api.sendOtp(flow.phone); flow.sentAt = Date.now(); render(); toast('A new OTP has been sent.'); } catch (e) { er.textContent = msg(e); rb.hidden = false; } };
    const ver = async () => {
      if (!/^\d{6}$/.test(o.value)) { er.textContent = 'Enter the 6-digit OTP.'; return; }
      busy(b, true, 'Verifying…'); er.textContent = '';
      try { me = await api.verifyOtp(flow.phone, o.value); startBeat(); if (!me.name) { flow.step = 'name'; render(); } else await enter(); }
      catch (e) { er.textContent = msg(e); busy(b, false, 'Verify and continue'); }
    };
    o.oninput = () => { o.value = o.value.replace(/\D/g, '').slice(0, 6); if (o.value.length === 6) ver(); };
    b.onclick = ver;
  } else {
    const n = document.getElementById('nm'), b = document.getElementById('sv'); n.focus();
    const save = async () => {
      if (n.value.trim().length < 2) { er.textContent = MSG.BAD_NAME; return; }
      busy(b, true, 'Saving…');
      try { await guard(api.setName(n.value.trim())); me.name = n.value.trim(); await enter(); } catch (e) { er.textContent = msg(e); busy(b, false, 'Continue'); }
    };
    b.onclick = save; n.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  }
}
async function enter() {
  flow = {};
  CAT = await guard(api.catalog()); me = Object.assign(me || {}, CAT.profile);
  const live = CAT.exams.filter((e) => e.active);
  if (live.length === 1) { EXAM = live[0].id; go('papers'); } else go('exams');
}
async function refreshCatalog() { CAT = await guard(api.catalog()); }
const exam = () => CAT.exams.find((e) => e.id === EXAM);

/* ---------- exam picker ---------- */
function exams() {
  app.innerHTML = header() + `<main class="wrap"><h1>Select your exam</h1><p class="note">Practise with official previous papers in the same screen layout as the real computer-based test.</p>
  <div class="exams">${CAT.exams.map((e) => `<button class="exam-card" data-e="${esc(e.id)}"${e.active ? '' : ' disabled'}><span class="grow"><b>${esc(e.name)}</b><small>${e.active ? `${e.papers.length} papers · ${e.papers.filter((p) => p.free).length} free` : 'Coming soon'}</small></span>${e.active ? (e.unlocked ? '<span class="tag">Unlocked</span>' : '<span class="tag lk">Free + ₹' + e.price + '</span>') : ''}</button>`).join('')}</div></main>`;
  wireHeader();
  app.querySelectorAll('[data-e]').forEach((b) => b.onclick = () => { EXAM = b.dataset.e; go('papers'); });
}

/* ---------- paper list ---------- */
function promo(e) {
  if (e.unlocked) return `<div class="promo ok"><div class="grow"><b>Full version unlocked.</b> All papers, answer keys and detailed English + Telugu solutions are open.</div></div>`;
  if (e.request && e.request.status === 'pending') return `<div class="promo pending"><div class="grow"><b>Payment under verification.</b> UPI reference ${esc(e.request.utr)}. We usually confirm within a few hours; this page updates by itself.${api.demo ? ' <button class="linkbtn" id="dappr">Demo: approve now</button>' : ''}</div><button class="btn" id="chk">Check status</button></div>`;
  const rej = e.request && e.request.status === 'rejected' && e.request.note !== 'Replaced by a newer request' ? `<br><span class="err">Your last payment (${esc(e.request.utr)}) could not be verified${e.request.note ? ': ' + esc(e.request.note) : ''}. Please check the reference number and submit again.</span>` : '';
  return `<div class="promo"><div class="grow"><b>Unlock all ${e.papers.length} papers for ₹${e.price}</b> (one-time). Get every year, answer keys, and detailed solutions in English and తెలుగు.${rej}</div><button class="btn blue" id="up">Unlock now</button></div>`;
}
function papers() {
  const e = exam(); const groups = {};
  e.papers.forEach((p) => { (groups[p.year] = groups[p.year] || []).push(p); });
  const years = Object.keys(groups).sort((a, b) => b - a);
  app.innerHTML = header() + `<main class="wrap">${CAT.exams.filter((x) => x.active).length > 1 ? '<div class="crumb"><button class="linkbtn" id="bk">← All exams</button></div>' : ''}
  <h1>${esc(e.name)}</h1><p class="note">120 questions · 90 minutes · no negative marking. Tap a paper to start.</p>
  ${promo(e)}
  <ul class="plist">${years.map((y) => `<li class="yr">${y}</li>${groups[y].map((p) => `<li><button class="prow${p.open ? ' open' : ''}" data-p="${esc(p.id)}" aria-label="${esc(p.short)}${p.open ? '' : ' (locked)'}">${p.open ? OPEN : LOCK}<span class="grow"><b>${esc(p.short)}</b><small>${p.questions} questions${p.key_source === 'attemptpro' ? ' · no official key (our answers)' : ''}${p.attempts ? ` · attempted ${p.attempts}× · best ${p.best}/${p.total}` : ''}</small></span>${p.free ? '<span class="tag">FREE</span>' : p.open ? '' : '<span class="tag lk">Locked</span>'}</button></li>`).join('')}`).join('')}</ul></main>`;
  wireHeader();
  const bk = document.getElementById('bk'); if (bk) bk.onclick = () => go('exams');
  const up = document.getElementById('up'); if (up) up.onclick = () => go('upgrade');
  const chk = document.getElementById('chk'); if (chk) chk.onclick = async () => { chk.disabled = true; await refreshCatalog(); render(); if (exam().unlocked) toast('Payment verified. Everything is unlocked!'); else toast('Still being verified.'); };
  const da = document.getElementById('dappr'); if (da) da.onclick = async () => { await api.demoApprove(); await refreshCatalog(); render(); toast('Payment verified. Everything is unlocked!'); };
  app.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
    const p = e.papers.find((x) => x.id === b.dataset.p);
    if (!p.open) return lockedDialog(p);
    openPaper(p.id);
  });
}
function lockedDialog(p) {
  const e = exam();
  if (e.request && e.request.status === 'pending') return dialog(p.short + ' is locked', `<p>Your payment (UPI reference ${esc(e.request.utr)}) is being verified. This paper opens as soon as it's confirmed.</p>`, [['OK', null, true]]);
  dialog(p.short + ' is locked', `<p>${esc(p.title)} is part of the full version.</p><p class="price">₹${e.price} <small>one-time · all ${e.papers.length} papers</small></p>`, [['Not now', null], ['Unlock all papers', () => go('upgrade'), true]]);
}

/* ---------- upgrade (manual UPI) ---------- */
function upiLink(e) { return `upi://pay?pa=${encodeURIComponent(C.UPI_ID)}&pn=${encodeURIComponent(C.UPI_NAME || 'AttemptPro')}&am=${e.price}.00&cu=INR&tn=${encodeURIComponent('AttemptPro ' + e.short + ' ' + String(me.phone).slice(-10))}`; }
function upgrade() {
  const e = exam(), link = upiLink(e);
  let qr = '';
  try { if (window.qrcode) { const q = window.qrcode(0, 'M'); q.addData(link); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } } catch (x) { qr = ''; }
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  app.innerHTML = header() + `<main class="wrap"><div class="crumb"><button class="linkbtn" id="bk">← Back to papers</button></div>
  <h1>Unlock the full version</h1><p class="price">₹${e.price} <small>one-time · ${esc(e.name)}</small></p>
  <ul class="ticks"><li>All ${e.papers.length} papers, ${e.papers[e.papers.length - 1]?.year}–${e.papers[0]?.year}</li><li>Answer key and your marked answers after every test</li><li>Detailed solutions in English and తెలుగు</li><li>Notes where we think the official key is wrong</li></ul>
  <h2 style="font-size:16px">1. Pay ₹${e.price} by UPI</h2>
  <div class="pay"><div class="qr" aria-label="UPI QR code">${qr || '<span class="note">Scan unavailable</span>'}</div><div>
  <p style="margin-top:0">Scan with any UPI app (PhonePe, Google Pay, Paytm, BHIM) or pay to:</p><p><span class="upi" id="uid">${esc(C.UPI_ID)}</span> <button class="linkbtn" id="cp">Copy</button></p>
  <p class="note">Payee: ${esc(C.UPI_NAME || 'AttemptPro')} · Amount: ₹${e.price}</p>${mobile ? `<a class="btn blue" href="${esc(link)}" style="display:inline-block;text-decoration:none">Pay with a UPI app</a>` : ''}</div></div>
  <h2 style="font-size:16px;margin-top:22px">2. Enter the UPI reference number</h2>
  <p class="note">After paying, open the payment in your UPI app and copy the 12-digit <b>UPI Ref. No. / UTR</b>.</p>
  <div class="field wide"><label for="utr">UPI reference (UTR)</label><input id="utr" inputmode="numeric" maxlength="22" placeholder="e.g. 412345678901" autocomplete="off"></div>
  <div class="err" id="er" role="alert"></div>
  <button class="btn blue" id="sub" style="margin-top:6px">Submit for verification</button>
  <p class="note" style="margin-top:14px">We match the reference with our bank statement and unlock your account, usually within a few hours.${C.SUPPORT_WHATSAPP ? ` Need help? <a href="https://wa.me/91${esc(C.SUPPORT_WHATSAPP)}?text=${encodeURIComponent('AttemptPro payment help. My number: ' + String(me.phone).slice(-10))}" target="_blank" rel="noopener">WhatsApp us</a>.` : ''}</p></main>`;
  wireHeader();
  document.getElementById('bk').onclick = () => go('papers');
  document.getElementById('cp').onclick = () => { navigator.clipboard?.writeText(C.UPI_ID).then(() => toast('UPI ID copied'), () => {}); };
  const u = document.getElementById('utr'), b = document.getElementById('sub'), er = document.getElementById('er');
  u.oninput = () => { u.value = u.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase(); };
  b.onclick = async () => {
    if (!/^[A-Z0-9]{10,22}$/.test(u.value)) { er.textContent = MSG.BAD_UTR; return; }
    b.disabled = true; b.textContent = 'Submitting…'; er.textContent = '';
    try { await guard(api.requestUnlock(e.id, u.value)); await refreshCatalog(); go('papers'); toast('Submitted. We will unlock your account after verification.'); }
    catch (x) { er.textContent = msg(x); b.disabled = false; b.textContent = 'Submit for verification'; }
  };
}

/* ---------- paper: load, resume ---------- */
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } } };
const runKey = () => `ap-run-${String(me.phone).slice(-10)}-${PAPER.id}`;
function saveRun() { try { localStorage.setItem(runKey(), JSON.stringify({ ans: st.ans, mark: st.mark, seen: st.seen, left: st.left, i: st.i, lang: st.lang, at: Date.now() })); } catch (e) { /* ignore */ } }
function clearRun() { try { localStorage.removeItem(runKey()); } catch (e) { /* ignore */ } }
async function openPaper(id) {
  app.innerHTML = header() + '<div class="load">Opening the paper…</div>'; wireHeader();
  try { PAPER = await guard(api.paper(id)); }
  catch (e) { if (e.code === 'LOCKED') { await refreshCatalog(); go('papers'); lockedDialog(exam().papers.find((p) => p.id === id)); } else if (view !== 'kicked') { go('papers'); toast(msg(e)); } return; }
  IMG = {}; PAPER.hasImg = PAPER.questions.some((q) => q.img) && !api.demo;
  st = fresh();
  let saved = null; try { saved = JSON.parse(LS.get(runKey())); } catch (e) { saved = null; }
  if (saved && saved.left > 0 && saved.ans && saved.ans.length === PAPER.questions.length && Date.now() - saved.at < 3 * 864e5) {
    view = 'ins'; render();
    dialog('Resume your test?', `<p>You have an unfinished attempt of ${esc(PAPER.short)} with ${saved.ans.filter((a) => a !== null).length} answers and ${hms(saved.left)} left.</p>`, [
      ['Start over', () => { clearRun(); }], ['Resume', () => { Object.assign(st, { ans: saved.ans, mark: saved.mark, seen: saved.seen, left: saved.left, i: saved.i, lang: saved.lang || 'en', sel: saved.ans.slice(), phase: 'exam' }); startExam(); }, true]]);
  } else go('ins');
}
function fresh() { const n = PAPER.questions.length; return { page: 1, lang: 'en', agree: false, i: 0, left: PAPER.minutes * 60, ans: Array(n).fill(null), sel: Array(n).fill(null), mark: Array(n).fill(false), seen: Array(n).fill(false), drawer: false, filter: 'all', xl: 'both' }; }
async function loadImgs() {
  if (PAPER.imgLoading || PAPER.imgDone) return;
  const names = [...new Set((PAPER.hasImg ? PAPER.questions.map((q) => q.img).filter(Boolean) : []).concat(...PAPER.passages.map((p) => p.imgs || [])))];
  if (!names.length) return;
  PAPER.imgLoading = true; PAPER.imgDone = true;
  try { IMG = await api.images(PAPER.id, names); } catch (e) { toast('The original paper images could not be loaded.'); }
  PAPER.imgLoading = false; if (view === 'exam') render();
}

/* ---------- instructions ---------- */
function ins() {
  const p = PAPER, per = p.sections.map((s, k) => p.questions.filter((q) => q.s === k).length);
  const top = `<div class="bar"><b>Instructions</b>${p.hasImg ? `<label>Default view: <select id="lg"><option value="en">English</option><option value="orig"${st.lang === 'orig' ? ' selected' : ''}>Original paper (English + తెలుగు)</option></select></label>` : ''}</div>`;
  const p1 = `<h1>General Instructions</h1><p class="note">Please read the instructions carefully.</p><ol>
  <li>Total duration of the examination is <b>${p.minutes} minutes</b>.</li>
  <li>The countdown timer in the top right corner shows the remaining time. When it reaches zero, the examination ends by itself.</li>
  <li>The Question Palette shows the status of each question:<div class="leg"><div>${ICON('nv', 1)} You have not visited the question yet.</div><div>${ICON('n', 3)} You have not answered the question.</div><div>${ICON('a', 5)} You have answered the question.</div><div>${ICON('m', 7)} Not answered, but marked for review.</div><div>${ICON('am', 9)} Answered and marked for review (will be evaluated).</div></div></li>
  <li>On a phone, tap <b>Questions</b> to open the palette.</li></ol>
  <h2>Answering a question</h2><ol start="5"><li>Select an option, then click <b>Save &amp; Next</b> to save it. Clicking a question number does <b>not</b> save the current answer.</li><li><b>Mark for Review &amp; Next</b> saves the answer and flags the question. <b>Clear Response</b> removes your answer.</li><li>Sections are shown on the top bar; you can move between sections at any time.</li></ol>`;
  const p2 = `<h1>Other Important Instructions</h1><p>${esc(p.title)}</p><div class="scroll"><table class="t"><thead><tr><th>Section</th><th>Questions</th><th>Marks each</th><th>Wrong answer</th></tr></thead><tbody>${p.sections.map((s, k) => `<tr><td>${esc(s)}</td><td class="n">${per[k]}</td><td class="n">1</td><td class="n">0</td></tr>`).join('')}<tr><th>Total</th><th class="n">${p.questions.length}</th><th></th><th></th></tr></tbody></table></div>
  <ol><li>There is no negative marking.</li>${p.passages.length ? '<li>Passage-based questions show the passage above the question.</li>' : ''}<li>${p.key_source === 'attemptpro' ? 'No official answer key was published for this paper; it is scored with AttemptPro\'s answers.' : 'The official answer key is used for scoring.'}</li>
  <li>${p.paid ? 'After you submit you will see your score, the answer key and detailed solutions.' : 'After you submit you will see your score and section-wise marks. Answer keys and detailed solutions are part of the full version.'}</li></ol>
  <label class="decl"><input type="checkbox" id="ag"${st.agree ? ' checked' : ''}><span>I have read and understood the instructions. This is a practice test for self-assessment.</span></label>`;
  app.innerHTML = header() + `<main class="ins">${top}${st.page === 1 ? p1 : p2}<div class="foot">${st.page === 1 ? '<button class="btn" id="bk">Back to papers</button><button class="btn blue" id="nx">Next &gt;</button>' : `<button class="btn" id="pv">&lt; Previous</button><button class="btn blue" id="go"${st.agree ? '' : ' disabled'}>I am ready to begin</button>`}</div></main>`;
  wireHeader();
  const lg = document.getElementById('lg'); if (lg) lg.onchange = (e) => { st.lang = e.target.value; };
  if (st.page === 1) { document.getElementById('bk').onclick = () => go('papers'); document.getElementById('nx').onclick = () => { st.page = 2; render(); scrollTo(0, 0); }; }
  else { const ag = document.getElementById('ag'), g = document.getElementById('go'); ag.onchange = () => { st.agree = ag.checked; g.disabled = !ag.checked; }; document.getElementById('pv').onclick = () => { st.page = 1; render(); }; g.onclick = () => { st.seen[0] = true; st.sel[0] = st.ans[0]; startExam(); }; }
}

/* ---------- CBT console ---------- */
function startExam() {
  view = 'exam'; clearInterval(tick);
  tick = setInterval(() => { st.left--; const t = document.getElementById('tm'); if (t) { t.textContent = hms(st.left); t.classList.toggle('low', st.left <= 300); } if (st.left % 15 === 0) saveRun(); if (st.left <= 0) finish(); }, 1000);
  saveRun(); render();
}
function status(k) { const a = st.ans[k] !== null, m = st.mark[k]; if (m && a) return 'am'; if (m) return 'm'; if (a) return 'a'; if (st.seen[k]) return 'n'; return 'nv'; }
function counts(ids) { const c = { a: 0, n: 0, nv: 0, m: 0, am: 0 }; ids.forEach((k) => c[status(k)]++); return c; }
function goQ(k) { const n = PAPER.questions.length; if (k < 0) k = 0; if (k >= n) k = 0; st.i = k; st.seen[k] = true; st.sel[k] = st.ans[k]; saveRun(); render(); }
function examHeader() {
  return `<header class="hdr"><div class="brand">AttemptPro<small>${esc(PAPER.title)}</small></div><div class="prof"><div class="av">${AV}</div><dl><dt>Candidate</dt><dd>${esc(me.name || 'Student')}</dd><dt>Paper</dt><dd>${esc(PAPER.short)}</dd><dt>Remaining Time</dt><dd><span class="time${st.left <= 300 ? ' low' : ''}" id="tm">${hms(st.left)}</span></dd></dl></div></header>`;
}
function examView() {
  const orig = st.lang === 'orig' && PAPER.hasImg; if (orig) loadImgs();
  const p = PAPER, q = p.questions[st.i], ids = p.questions.map((x, k) => x.s === q.s ? k : -1).filter((k) => k >= 0), c = counts(ids), pa = q.p != null ? p.passages[q.p] : null;
  const ready = !orig || Object.keys(IMG).length;
  const paImgs = pa ? (pa.imgs || []).map((s) => IMG[s] ? `<img class="orig" src="${esc(IMG[s])}" alt="Passage as printed in the official paper">` : '').join('') : '';
  const needImg = pa && (orig || !(pa.text || []).length) && (pa.imgs || []).length;
  if (needImg) loadImgs();
  const passage = pa ? `<div class="pass"><b>${esc(pa.title)}</b>${needImg ? (paImgs || '<p class="note">Loading the passage…</p>') : (pa.text || []).map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : '';
  app.innerHTML = examHeader() + `<div class="exam"><section class="main">
  <div class="paperbar"><span>${esc(p.short)}</span><span><button id="qp">Question Paper</button><button id="ib">Instructions</button><button class="drawer-btn" id="db">Questions (${st.ans.filter((a) => a !== null).length}/${p.questions.length})</button></span></div>
  <div class="secs"><span>Sections</span>${p.sections.map((s, k) => `<button class="sec${q.s === k ? ' on' : ''}" data-s="${k}">${esc(s)}</button>`).join('')}</div>
  <div class="qh"><b>Question No. ${q.n}</b>${p.hasImg ? `<label>View in <select id="vl"><option value="en">English</option><option value="orig"${orig ? ' selected' : ''}>Original (English + తెలుగు)</option></select></label>` : ''}</div>
  <div class="qbody">${passage}${orig && q.img ? (ready && IMG[q.img] ? `<img class="orig" src="${esc(IMG[q.img])}" alt="Question ${q.n} as printed in the official paper"><p class="note">Choose your answer by option number:</p>` : '<p class="note">Loading the original paper…</p>') : `<p class="qt">${esc(q.q)}</p>`}
  <div class="opts" role="radiogroup" aria-label="Options">${q.o.map((o, j) => `<label class="opt"><input type="radio" name="o" value="${j + 1}"${st.sel[st.i] === j + 1 ? ' checked' : ''}><span>${orig && q.img ? `Option ${j + 1}` : esc(o)}</span></label>`).join('')}</div></div>
  <div class="acts"><button class="btn" id="mk">Mark for Review &amp; Next</button><button class="btn" id="cl">Clear Response</button><span class="sp"></span><button class="btn blue" id="sv">Save &amp; Next</button></div>
  </section><aside class="side${st.drawer ? ' open' : ''}" id="side" aria-label="Question palette">
  <div class="who"><div class="av">${AV}</div><div>${esc(me.name || 'Student')}</div></div>
  <div class="lg"><div>${ICON('a', c.a, 1)} Answered</div><div>${ICON('n', c.n, 1)} Not Answered</div><div>${ICON('nv', c.nv, 1)} Not Visited</div><div>${ICON('m', c.m, 1)} Marked for Review</div><div class="w">${ICON('am', c.am, 1)} Answered &amp; Marked for Review (will be considered for evaluation)</div></div>
  <div class="view">You are viewing <b>${esc(p.sections[q.s])}</b> section</div><div class="choose">Choose a Question</div>
  <div class="pgrid">${ids.map((k) => `<button class="st ${status(k)}${k === st.i ? ' cur' : ''}" data-q="${k}" aria-label="Question ${p.questions[k].n}">${p.questions[k].n}</button>`).join('')}</div>
  <div class="end"><button class="btn" id="dc">Close</button><button class="btn blue" id="sb">Submit</button></div></aside></div>`;
  const side = document.getElementById('side');
  app.querySelectorAll('input[name=o]').forEach((r) => r.onchange = () => { st.sel[st.i] = +r.value; });
  app.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { st.drawer = false; goQ(+b.dataset.q); });
  app.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => goQ(p.questions.findIndex((x) => x.s === +b.dataset.s)));
  const vl = document.getElementById('vl'); if (vl) vl.onchange = (e) => { st.lang = e.target.value; render(); };
  document.getElementById('sv').onclick = () => { st.ans[st.i] = st.sel[st.i]; st.mark[st.i] = false; goQ(st.i + 1); };
  document.getElementById('mk').onclick = () => { st.ans[st.i] = st.sel[st.i]; st.mark[st.i] = true; goQ(st.i + 1); };
  document.getElementById('cl').onclick = () => { st.sel[st.i] = null; st.ans[st.i] = null; saveRun(); render(); };
  document.getElementById('sb').onclick = summaryDialog;
  document.getElementById('db').onclick = () => { st.drawer = true; side.classList.add('open'); };
  document.getElementById('dc').onclick = () => { st.drawer = false; side.classList.remove('open'); };
  document.getElementById('ib').onclick = () => dialog('Instructions', `<p>Click a question number to go to it (this does not save the current answer). <b>Save &amp; Next</b> saves your answer. <b>Mark for Review &amp; Next</b> saves it and flags the question.</p><div class="leg"><div>${ICON('nv', 1)} Not visited</div><div>${ICON('n', 3)} Not answered</div><div>${ICON('a', 5)} Answered</div><div>${ICON('m', 7)} Marked for review</div><div>${ICON('am', 9)} Answered &amp; marked for review</div></div>`, [['Close', null, true]]);
  document.getElementById('qp').onclick = () => dialog('Question Paper', `<div class="scroll"><table class="t"><tbody>${p.questions.map((x) => `<tr><td class="n">${x.n}</td><td>${esc(x.q)}</td></tr>`).join('')}</tbody></table></div>`, [['Close', null, true]]);
}
function statusTable() {
  const p = PAPER;
  return `<div class="scroll"><table class="t"><thead><tr><th>Section</th><th>Questions</th><th>Answered</th><th>Not answered</th><th>Marked</th><th>Answered &amp; marked</th><th>Not visited</th></tr></thead><tbody>${p.sections.map((s, k) => { const ids = p.questions.map((x, j) => x.s === k ? j : -1).filter((j) => j >= 0), c = counts(ids); return `<tr><td>${esc(s)}</td><td class="n">${ids.length}</td><td class="n">${c.a}</td><td class="n">${c.n}</td><td class="n">${c.m}</td><td class="n">${c.am}</td><td class="n">${c.nv}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function summaryDialog() { dialog('Exam Summary', statusTable() + '<p style="margin-top:12px"><b>Are you sure you want to submit for final marking?</b> No changes will be allowed after submission.</p>', [['No', null], ['Yes, submit', finish, true]]); }
async function finish() {
  clearInterval(tick); modal.hidden = true;
  const seconds = PAPER.minutes * 60 - Math.max(0, st.left);
  app.innerHTML = header() + '<div class="load">Submitting your answers…</div>'; wireHeader();
  for (let tries = 0; ; tries++) {
    try { RESULT = await guard(api.submit(PAPER.id, st.ans, seconds)); break; }
    catch (e) {
      if (view === 'kicked') return;
      if (tries >= 2) { app.innerHTML = header() + `<main class="wrap"><h1>Could not submit</h1><p>Your answers are saved on this device. Check your internet connection and try again.</p><button class="btn blue" id="rt">Try again</button></main>`; wireHeader(); document.getElementById('rt').onclick = finish; return; }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  clearRun(); st.filter = 'all'; st.xl = 'both'; refreshCatalog().catch(() => {}); go('result');
}

/* ---------- result ---------- */
function result() {
  const p = PAPER, s = RESULT.summary, paid = RESULT.paid && RESULT.detail;
  const acc = s.correct + s.wrong ? Math.round(s.correct / (s.correct + s.wrong) * 100) : 0;
  const sec = (s.sections || []).map((x) => `<tr><td>${esc(p.sections[x.s])}</td><td class="n">${x.correct} / ${x.of}</td></tr>`).join('');
  let sols = '';
  if (paid) {
    const D = {}; RESULT.detail.forEach((d) => { D[d.n] = d; });
    const got = p.questions.map((q, k) => { const k2 = D[q.n].k; const a = s.answers[k]; return k2 == null ? 'nk' : a == null ? 'sk' : a === k2 ? 'ok' : 'no'; });
    const show = p.questions.map((q, k) => k).filter((k) => st.filter === 'all' || got[k] === st.filter || (st.filter === 'flag' && D[p.questions[k].n].note));
    const lab = { ok: 'Correct', no: 'Wrong', sk: 'Not answered', nk: 'Not scored' };
    const cnt = (g) => got.filter((x) => x === g).length;
    sols = `<div class="filters"><b style="margin-right:6px">Solutions</b>${[['all', 'All'], ['no', 'Wrong ' + cnt('no')], ['sk', 'Not answered ' + cnt('sk')], ['ok', 'Correct ' + cnt('ok')], ['flag', 'Reviewer notes']].map(([v, t]) => `<button class="chip${st.filter === v ? ' on' : ''}" data-f="${v}">${t}</button>`).join('')}<span style="flex:1"></span>${[['both', 'English + తెలుగు'], ['en', 'English'], ['te', 'తెలుగు']].map(([v, t]) => `<button class="chip${st.xl === v ? ' on' : ''}" data-x="${v}">${t}</button>`).join('')}</div>
    ${show.map((k) => { const q = p.questions[k], d = D[q.n], g = got[k], a = s.answers[k], pa = q.p != null ? p.passages[q.p] : null; return `<article class="sol ${g}"><div class="meta"><span>Q${q.n} · ${esc(p.sections[q.s])}${q.t ? ' · ' + esc(q.t) : ''}</span><span>${lab[g]}</span></div>${pa && p.questions[k - 1]?.p !== q.p && (pa.text || []).length ? `<details><summary>Passage</summary>${pa.text.map((t) => `<p>${esc(t)}</p>`).join('')}</details>` : ''}<p style="margin:6px 0 0;font-weight:600">${esc(q.q)}</p>
    <ul>${q.o.map((o, j) => `<li class="${j + 1 === d.k ? 'r' : j + 1 === a ? 'w' : ''}">${j + 1}. ${esc(o)}${j + 1 === d.k ? (p.key_source === 'attemptpro' ? ' ✓ our answer' : ' ✓ official key') : ''}${j + 1 === a && j + 1 !== d.k ? ' (your answer)' : ''}</li>`).join('')}</ul>
    <div class="exp">${st.xl !== 'te' && d.en ? `<p>${esc(d.en)}</p>` : ''}${st.xl !== 'en' && d.te ? `<p class="te" lang="te">${esc(d.te)}</p>` : ''}</div>${d.note ? `<span class="flag">${esc(d.note)}</span>` : ''}</article>`; }).join('') || '<p class="note">No questions in this group.</p>'}`;
  } else {
    const e = exam();
    sols = `<div class="locked-sol">${LOCK.replace('class="lock"', 'class="lock" style="width:32px;height:32px"')}<h2>See where you went wrong</h2><p>The answer key, your marked answers and detailed solutions in English and తెలుగు are part of the full version, along with all ${e.papers.length} papers.</p>${e.request && e.request.status === 'pending' ? '<p class="note">Your payment is being verified. Solutions for this attempt open automatically once it\'s confirmed (find it under “Past attempts”).</p>' : `<button class="btn blue" id="up">Unlock for ₹${e.price}</button>`}</div>`;
  }
  app.innerHTML = header() + `<main class="res"><div class="crumb"><button class="linkbtn" id="home">← All papers</button></div><h1 style="font-size:19px;margin:0 0 10px">${esc(p.title)}</h1>
  <div class="score"><div class="big">${s.correct}<small> / ${s.total}</small></div><div class="stats"><div><b>${acc}%</b>accuracy</div><div><b>${s.wrong}</b>wrong</div><div><b>${s.skipped}</b>not answered</div><div><b>${hms(s.seconds)}</b>time taken</div></div><span style="flex:1"></span><button class="btn blue" id="again">Retake</button><button class="btn" id="past">Past attempts</button></div>
  <div class="scroll"><table class="t"><thead><tr><th>Section</th><th>Score</th></tr></thead><tbody>${sec}</tbody></table></div>${sols}</main>`;
  wireHeader();
  document.getElementById('home').onclick = () => go('papers');
  document.getElementById('again').onclick = () => openPaper(p.id);
  document.getElementById('past').onclick = () => pastAttempts();
  const up = document.getElementById('up'); if (up) up.onclick = () => go('upgrade');
  app.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { st.filter = b.dataset.f; render(); });
  app.querySelectorAll('[data-x]').forEach((b) => b.onclick = () => { st.xl = b.dataset.x; render(); });
}
async function pastAttempts() {
  let list = [];
  try { list = await guard(api.attempts(PAPER.id)); } catch (e) { return; }
  dialog('Past attempts · ' + PAPER.short, list.length ? `<div class="scroll"><table class="t"><thead><tr><th>Date</th><th>Score</th><th>Time</th><th></th></tr></thead><tbody>${list.map((a) => `<tr><td>${new Date(a.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td><td class="n">${a.correct} / ${a.total}</td><td class="n">${hms(a.seconds)}</td><td><button class="linkbtn" data-a="${esc(a.id)}">Open</button></td></tr>`).join('')}</tbody></table></div>` : '<p>No attempts yet.</p>', [['Close', null, true]]);
  document.querySelectorAll('[data-a]').forEach((b) => b.onclick = async () => { modal.hidden = true; try { RESULT = await guard(api.attempt(b.dataset.a)); st.filter = 'all'; go('result'); } catch (e) { toast(msg(e)); } });
}

/* ---------- router ---------- */
function render() {
  app.classList.toggle('fix', view === 'exam');
  if (view === 'login' || view === 'kicked') return login();
  if (!me || !CAT) { app.innerHTML = '<div class="load">Loading…</div>'; return; }
  ({ exams, papers, upgrade, ins, exam: examView, result })[view]?.();
}
addEventListener('beforeunload', (e) => { if (view === 'exam') { saveRun(); e.preventDefault(); e.returnValue = ''; } });
(async function boot() {
  try {
    const s = await api.init();
    if (s.state === 'in') { me = s.profile; CAT = s.catalog; startBeat(); if (!me.name) { flow = { step: 'name' }; go('login'); } else await enter(); }
    else if (s.state === 'kicked') { await api.signOut(true); view = 'kicked'; render(); }
    else go('login');
  } catch (e) { app.innerHTML = '<div class="load">AttemptPro could not load. Check your internet connection and reload the page.</div>'; }
})();
})();
