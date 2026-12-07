// AttemptPro data layer. Two backends with the same methods:
//  - Supabase (real OTP via MSG91 hook, server-side grading and locking)
//  - Demo (no server; OTP 123456; everything stored in this browser)
(function () {
  const C = window.AP_CONFIG || {};
  const err = (m) => Object.assign(new Error(m), { code: m });

  // ---------------- Supabase ----------------
  function supabaseApi() {
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'attemptpro-auth' }
    });
    const rpc = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, args || {});
      if (error) throw err((error.message || 'ERROR').trim());
      return data;
    };
    const e164 = (p) => '+91' + p;
    return {
      demo: false,
      async init() {
        const { data } = await sb.auth.getSession();
        const was = localStorage.getItem('ap-in') === '1';
        if (!data.session) return { state: was ? 'kicked' : 'out' };
        if (!(await rpc('session_ok'))) return { state: 'kicked' };
        const cat = await rpc('get_catalog');
        return { state: 'in', profile: cat.profile, catalog: cat };
      },
      async sendOtp(phone) {
        const { error } = await sb.auth.signInWithOtp({ phone: e164(phone), options: { channel: 'sms' } });
        if (error) throw err(/rate|seconds|security purposes/i.test(error.message) ? 'OTP_WAIT' : 'OTP_SEND');
      },
      async verifyOtp(phone, code) {
        const { error } = await sb.auth.verifyOtp({ phone: e164(phone), token: code, type: 'sms' });
        if (error) throw err(/expired/i.test(error.message) ? 'OTP_EXPIRED' : 'OTP_WRONG');
        const prof = await rpc('claim_session');
        localStorage.setItem('ap-in', '1');
        return prof;
      },
      async signOut(local) {
        localStorage.removeItem('ap-in');
        try { await sb.auth.signOut({ scope: local ? 'local' : 'local' }); } catch (e) { /* already gone */ }
      },
      sessionOk: () => rpc('session_ok').catch(() => false),
      setName: (name) => rpc('set_name', { p_name: name }),
      catalog: () => rpc('get_catalog'),
      paper: (id) => rpc('get_paper', { p_paper: id }),
      submit: (id, answers, seconds) => rpc('submit_attempt', { p_paper: id, p_answers: answers, p_seconds: seconds }),
      attempt: (id) => rpc('get_attempt', { p_attempt: id }),
      attempts: (paper) => rpc('my_attempts', { p_paper: paper }),
      requestUnlock: (exam, utr) => rpc('request_unlock', { p_exam: exam, p_utr: utr }),
      async images(paper, names) {
        if (!names.length) return {};
        const out = {};
        for (let i = 0; i < names.length; i += 100) {
          const part = names.slice(i, i + 100);
          const { data, error } = await sb.storage.from('paper-images').createSignedUrls(part.map((n) => paper + '/' + n), 6 * 3600);
          if (error) throw err('IMAGES');
          data.forEach((d, k) => { if (d.signedUrl) out[part[k]] = d.signedUrl; });
        }
        return out;
      },
      adminRequests: (status) => rpc('admin_requests', { p_status: status }),
      adminReview: (id, ok, note) => rpc('admin_review', { p_request: id, p_approve: ok, p_note: note || null }),
      adminGrant: (phone, exam) => rpc('admin_grant', { p_phone: phone, p_exam: exam }),
      adminStats: () => rpc('admin_stats')
    };
  }

  // ---------------- Demo ----------------
  function demoApi() {
    const mem = {};
    const ss = { getItem: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return mem[k] ?? null; } },
                 setItem: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
                 removeItem: (k) => { try { sessionStorage.removeItem(k); } catch (e) { delete mem[k]; } } };
    const ls = { getItem: (k) => { try { return localStorage.getItem(k); } catch (e) { return mem['l' + k] ?? null; } },
                 setItem: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { mem['l' + k] = v; } },
                 removeItem: (k) => { try { localStorage.removeItem(k); } catch (e) { delete mem['l' + k]; } } };
    const KEY = 'attemptpro-demo';
    const load = () => { try { return JSON.parse(ls.getItem(KEY)) || { users: {}, requests: [] }; } catch (e) { return { users: {}, requests: [] }; } };
    const save = (db) => { try { ls.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked */ } };
    const sidKey = 'attemptpro-demo-sid';
    let SID = ss.getItem(sidKey) || '';
    let PHONE = ss.getItem('attemptpro-demo-phone') || '';
    let PAPERS = null;
    const EXAM = { id: 'tg-lawcet-3y', name: 'CET', short: 'CET', price: 199, active: true };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    async function papers() {
      if (PAPERS) return PAPERS;
      const base = C.DEMO_DATA || 'demo-data/';
      const idx = await fetch(base + 'papers/index.json').then((r) => { if (!r.ok) throw err('LOAD'); return r.json(); });
      PAPERS = await Promise.all(idx.map((id) => fetch(base + 'papers/' + id + '.json').then((r) => r.json())));
      return PAPERS;
    }
    const me = () => {
      const db = load(); const u = db.users[PHONE];
      if (!PHONE || !u) throw err('NOT_SIGNED_IN');
      if (u.active !== SID) throw err('SESSION_REVOKED');
      return { db, u };
    };
    const has = (u) => !!(u.ent && u.ent[EXAM.id]);
    const keyed = (p) => p.questions.filter((q) => q.k != null);
    function summary(p, a) {
      const sections = p.sections.map((s, k) => {
        const qs = p.questions.map((q, i) => [q, i]).filter(([q]) => q.s === k && q.k != null);
        return { s: k, correct: qs.filter(([q, i]) => a.answers[i] === q.k).length, of: qs.length };
      });
      return { id: a.id, paper: p.id, correct: a.correct, wrong: a.wrong, skipped: a.skipped, total: a.total, seconds: a.seconds, at: a.at, answers: a.answers, sections };
    }
    const detail = (p) => p.questions.map((q) => ({ n: q.n, k: q.k, en: q.en, te: q.te, note: q.note }));
    const strip = (p) => ({ id: p.id, exam: p.exam, title: p.title, short: p.short, minutes: p.minutes, sections: p.sections, key_source: p.key_source, free: p.free,
      passages: p.passages, questions: p.questions.map((q) => ({ n: q.n, s: q.s, t: q.t, q: q.q, o: q.o, img: null, p: q.p })) });
    async function catalog() {
      const { u } = me(); const ps = await papers();
      const db = load();
      const req = db.requests.filter((r) => r.phone === PHONE).sort((a, b) => b.at.localeCompare(a.at))[0];
      return {
        profile: { name: u.name, phone: '91' + PHONE, admin: PHONE === '9999999999' },
        exams: [Object.assign({}, EXAM, {
          unlocked: has(u), request: req ? { status: req.status, utr: req.utr, at: req.at, note: req.note } : null,
          papers: ps.slice().sort((a, b) => b.year - a.year || a.shift - b.shift).map((p) => {
            const at = (u.attempts || []).filter((a) => a.paper === p.id);
            return { id: p.id, title: p.title, short: p.short, year: p.year, shift: p.shift, minutes: p.minutes, questions: p.questions.length, free: p.free, key_source: p.key_source,
              open: p.free || has(u), attempts: at.length, best: at.length ? Math.max(...at.map((a) => a.correct)) : null, total: keyed(p).length };
          })
        })]
      };
    }
    return {
      demo: true,
      async init() {
        if (!PHONE || !SID) return { state: 'out' };
        try { const cat = await catalog(); return { state: 'in', profile: cat.profile, catalog: cat }; }
        catch (e) { return { state: e.code === 'SESSION_REVOKED' ? 'kicked' : 'out' }; }
      },
      async sendOtp(phone) { await wait(500); this._pending = phone; },
      async verifyOtp(phone, code) {
        await wait(400);
        if (code !== '123456') throw err('OTP_WRONG');
        const db = load(); db.users[phone] = db.users[phone] || { name: null, attempts: [], ent: {} };
        SID = Math.random().toString(36).slice(2); PHONE = phone;
        ss.setItem(sidKey, SID); ss.setItem('attemptpro-demo-phone', PHONE);
        db.users[phone].active = SID; save(db);
        return { name: db.users[phone].name, phone: '91' + phone, admin: phone === '9999999999' };
      },
      async signOut() { SID = ''; PHONE = ''; ss.removeItem(sidKey); ss.removeItem('attemptpro-demo-phone'); },
      async sessionOk() { try { me(); return true; } catch (e) { return false; } },
      async setName(name) { const { db, u } = me(); u.name = name.trim(); save(db); },
      catalog,
      async paper(id) {
        const { u } = me(); const p = (await papers()).find((x) => x.id === id);
        if (!p) throw err('NOT_FOUND'); if (!p.free && !has(u)) throw err('LOCKED');
        return Object.assign(strip(p), { paid: has(u) });
      },
      async submit(id, answers, seconds) {
        const { db, u } = me(); const p = (await papers()).find((x) => x.id === id);
        if (!p.free && !has(u)) throw err('LOCKED');
        let c = 0, w = 0, s = 0, t = 0;
        p.questions.forEach((q, i) => { if (q.k == null) return; t++; if (answers[i] == null) s++; else if (answers[i] === q.k) c++; else w++; });
        const a = { id: Math.random().toString(36).slice(2), paper: id, answers, correct: c, wrong: w, skipped: s, total: t, seconds: Math.min(seconds, p.minutes * 60), at: new Date().toISOString() };
        (u.attempts = u.attempts || []).push(a); save(db);
        return { summary: summary(p, a), paid: has(u), detail: has(u) ? detail(p) : null };
      },
      async attempt(id) {
        const { u } = me(); const a = (u.attempts || []).find((x) => x.id === id); if (!a) throw err('NOT_FOUND');
        const p = (await papers()).find((x) => x.id === a.paper);
        return { summary: summary(p, a), paid: has(u), detail: has(u) ? detail(p) : null };
      },
      async attempts(paper) { const { u } = me(); return (u.attempts || []).filter((a) => a.paper === paper).reverse().map((a) => ({ id: a.id, correct: a.correct, total: a.total, seconds: a.seconds, at: a.at })); },
      async requestUnlock(exam, utr) {
        const { db, u } = me(); const ref = String(utr || '').replace(/\s/g, '').toUpperCase();
        if (has(u)) throw err('ALREADY_UNLOCKED');
        if (!/^[A-Z0-9]{10,22}$/.test(ref)) throw err('BAD_UTR');
        if (db.requests.some((r) => r.utr === ref && r.status !== 'rejected')) throw err('UTR_USED');
        db.requests.forEach((r) => { if (r.phone === PHONE && r.status === 'pending') { r.status = 'rejected'; r.note = 'Replaced by a newer request'; } });
        db.requests.push({ id: Math.random().toString(36).slice(2), phone: PHONE, name: u.name, exam, amount: 199, utr: ref, status: 'pending', at: new Date().toISOString() });
        save(db); return { status: 'pending', utr: ref };
      },
      async images(paper, names) { const base = C.DEMO_DATA || 'demo-data/'; const o = {}; names.forEach((n) => { o[n] = base + 'img/' + paper + '/' + n; }); return o; },
      // demo-only shortcut so the full paid flow can be tried without an admin
      async demoApprove() { const db = load(); db.requests.forEach((r) => { if (r.phone === PHONE && r.status === 'pending') { r.status = 'approved'; r.reviewed_at = new Date().toISOString(); db.users[PHONE].ent = { [EXAM.id]: true }; } }); save(db); },
      async demoReset() { ls.removeItem(KEY); await this.signOut(); },
      async adminRequests(status) { const db = load(); return db.requests.filter((r) => status === 'all' || r.status === status).map((r) => Object.assign({}, r, { phone: '91' + r.phone })).reverse(); },
      async adminReview(id, ok, note) { const db = load(); const r = db.requests.find((x) => x.id === id); r.status = ok ? 'approved' : 'rejected'; r.note = note || null; r.reviewed_at = new Date().toISOString(); if (db.users[r.phone]) db.users[r.phone].ent = ok ? { [EXAM.id]: true } : {}; save(db); },
      async adminGrant(phone, exam) { const db = load(); const p = String(phone).replace(/\D/g, '').slice(-10); if (!db.users[p]) throw err('NO_SUCH_USER'); db.users[p].ent = { [exam]: true }; save(db); },
      async adminStats() { const db = load(); const us = Object.values(db.users); return { users: us.length, paid: us.filter((u) => u.ent && Object.keys(u.ent).length).length, pending: db.requests.filter((r) => r.status === 'pending').length, attempts: us.reduce((n, u) => n + (u.attempts || []).length, 0), revenue: db.requests.filter((r) => r.status === 'approved').length * 199 }; }
    };
  }

  window.AP_API = C.SUPABASE_URL ? supabaseApi() : demoApi();
})();
