import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { basename } from 'node:path';
import { createPdf, reportHtml } from './report.js';

const app = express();
const templates = JSON.parse(readFileSync(new URL('./public/checklists.json', import.meta.url)));
const demo = process.env.DEMO_MODE === 'true';
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY } = process.env;
if (!demo && (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY)) {
  throw new Error('Configure Supabase or explicitly enable DEMO_MODE.');
}
const db = demo ? null : createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const auth = demo ? null : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const defaultRecipient = 'maintenancesup@jvcplaza.vn';
const base = '.demo-data';
let local;
const demoSessions = new Map();
if (demo) {
  mkdirSync(base, { recursive: true });
  try { local = JSON.parse(readFileSync(`${base}/data.json`)); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    local = {
      reports: {},
      profiles: {
        technician: { id: 'technician', email: 'kythuat@example.test', name: 'Nguyễn Minh Anh', role: 'technician', active: true },
        second: { id: 'second', email: 'kythuat2@example.test', name: 'Trần Anh Tuấn', role: 'technician', active: true },
        third: { id: 'third', email: 'kythuat3@example.test', name: 'Kỹ thuật viên 3', role: 'technician', active: true },
        fourth: { id: 'fourth', email: 'kythuat4@example.test', name: 'Kỹ thuật viên 4', role: 'technician', active: true },
        fifth: { id: 'fifth', email: 'kythuat5@example.test', name: 'Kỹ thuật viên 5', role: 'technician', active: true },
        admin: { id: 'admin', email: 'quantri@example.test', name: 'Quản trị viên', role: 'admin', active: true },
      },
      recipient: defaultRecipient,
    };
  }
}
function flush() {
  writeFileSync(`${base}/data.tmp`, JSON.stringify(local));
  renameSync(`${base}/data.tmp`, `${base}/data.json`);
}
function problem(status, message, details) {
  throw Object.assign(new Error(message), { status, details });
}
async function result(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
async function readReport(id) {
  const row = demo ? local.reports[id] : await result(db.from('plaza_reports').select().eq('id', id).maybeSingle());
  if (!row) problem(404, 'Không tìm thấy phiếu.');
  return row;
}
async function updateReport(previous, changes, filters = {}) {
  if (demo) {
    const current = local.reports[previous.id];
    if (current.revision !== previous.revision || Object.entries(filters).some(([key, value]) => current[key] !== value)) return null;
    local.reports[previous.id] = { ...current, ...changes };
    flush();
    return local.reports[previous.id];
  }
  let query = db.from('plaza_reports').update(changes).eq('id', previous.id).eq('revision', previous.revision);
  for (const [key, value] of Object.entries(filters)) {
    query = value === null ? query.is(key, null) : query.eq(key, value);
  }
  return result(query.select().maybeSingle());
}
async function upload(bucket, key, bytes, contentType) {
  if (demo) {
    writeFileSync(`${base}/${basename(key)}`, bytes);
  } else {
    await result(db.storage.from(bucket).upload(key, bytes, { contentType, upsert: false }));
  }
}
async function download(bucket, key) {
  if (demo) return readFileSync(`${base}/${basename(key)}`);
  return Buffer.from(await (await result(db.storage.from(bucket).download(key))).arrayBuffer());
}
async function remove(bucket, key) {
  if (demo) {
    const { unlink } = await import('node:fs/promises');
    await unlink(`${base}/${basename(key)}`);
  } else {
    await result(db.storage.from(bucket).remove([key]));
  }
}
async function profile(id) {
  return demo ? local.profiles[id] : result(db.from('plaza_profiles').select().eq('id', id).maybeSingle());
}
async function recipient() {
  return demo ? local.recipient : (await result(db.from('plaza_settings').select('recipient').eq('id', 1).single())).recipient;
}
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : problem(403, 'Cần quyền quản trị.');
function requireOwner(report, user, draft = false) {
  if (report.owner_id !== user.id || (draft && (report.submitted_at || user.role !== 'technician'))) {
    problem(403, 'Bạn không có quyền thực hiện thao tác này.');
  }
}
function visible(report, user) {
  if (!report.submitted_at && user.id !== report.owner_id) problem(404, 'Không tìm thấy phiếu.');
}
const publicReport = ({ pdf_path, mail_recipient, ...row }) => row;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value + 'Z')) && new Date(value + 'Z').toISOString().slice(0, 16) === value;
function cleanForm(body, template) {
  if (!validDate(body.inspected_at)) problem(422, 'Ngày giờ kiểm tra không hợp lệ.');
  const answers = {};
  for (const item of template.items) {
    const answer = body.answers?.[item.id];
    if (answer === undefined || answer === '') continue;
    if (typeof answer !== 'string' || !Object.hasOwn(item.choices, answer)) problem(422, `Kết quả không hợp lệ tại ${item.label}.`);
    answers[item.id] = answer;
  }
  for (const field of ['conclusion', 'notes']) {
    if (typeof body[field] !== 'string' || body[field].length > 2000) problem(422, 'Kết luận và ghi chú tối đa 2.000 ký tự.');
  }
  return { inspected_at: body.inspected_at, answers, conclusion: body.conclusion, notes: body.notes };
}

app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const origin = req.get('origin');
  res.vary('Origin');
  if (origin && origin === process.env.WEB_ORIGIN) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
app.get('/api/config', (req, res) => res.json({ demo }));
app.post('/api/login', async (req, res) => {
  let token, refresh = null, user;
  if (demo) {
    user = Object.hasOwn(local.profiles, req.body.demoRole ?? '') ? local.profiles[req.body.demoRole] : null;
    if (!user?.active) problem(401, 'Tài khoản không khả dụng.');
    token = randomUUID();
    demoSessions.set(token, user.id);
  } else {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({
      email: req.body.email, password: req.body.password,
    });
    if (error) problem(401, 'Email hoặc mật khẩu không hợp lệ.');
    user = await profile(data.user.id);
    if (!user?.active) problem(403, 'Tài khoản chưa được cấp quyền.');
    token = data.session.access_token;
    refresh = data.session.refresh_token;
  }
  res.json({ token, refresh, user });
});
app.post('/api/session/refresh', async (req, res) => {
  if (demo || typeof req.body.refresh !== 'string') problem(401, 'Vui lòng đăng nhập lại.');
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.refreshSession({ refresh_token: req.body.refresh });
  if (error || !data.user || !(await profile(data.user.id))?.active) problem(401, 'Vui lòng đăng nhập lại.');
  res.json({ token: data.session.access_token, refresh: data.session.refresh_token });
});
app.use('/api', async (req, res, next) => {
  const token = req.get('authorization')?.replace(/^Bearer /, '');
  if (!token) problem(401, 'Vui lòng đăng nhập.');
  const id = demo ? demoSessions.get(token) : (await auth.auth.getUser(token)).data.user?.id;
  const user = id && await profile(id);
  if (!user?.active) problem(401, 'Phiên đăng nhập đã hết hạn hoặc tài khoản đã bị khóa.');
  req.user = user;
  next();
});
app.get('/api/me', (req, res) => res.json(req.user));
app.get('/api/reports', async (req, res) => {
  let rows;
  if (demo) rows = Object.values(local.reports);
  else {
    rows = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const query = db.from('plaza_reports')
        .select('id,owner_id,owner_name,shift,inspected_at,submitted_at,created_at,mail_status')
        .order('id').range(offset, offset + pageSize - 1);
      const page = await result(req.user.role === 'admin' ? query.not('submitted_at', 'is', null)
        : query.or(`submitted_at.not.is.null,owner_id.eq.${req.user.id}`));
      rows.push(...page);
      if (page.length < pageSize) break;
    }
  }
  res.json(rows.filter(row => row.submitted_at || row.owner_id === req.user.id)
    .sort((a, b) => (b.submitted_at || b.created_at).localeCompare(a.submitted_at || a.created_at))
    .map(({ id, owner_id, owner_name, shift, inspected_at, submitted_at, mail_status }) =>
      ({ id, owner_id, owner_name, shift, inspected_at, submitted_at, mail_status })));
});
app.post('/api/reports', async (req, res) => {
  if (req.user.role !== 'technician') problem(403, 'Chỉ kỹ thuật viên có thể lập phiếu.');
  if (!Object.hasOwn(templates, req.body.shift) || !validDate(req.body.inspected_at)) problem(422, 'Ca hoặc ngày giờ không hợp lệ.');
  const report = {
    id: randomUUID(), owner_id: req.user.id, owner_name: req.user.name, shift: req.body.shift,
    inspected_at: req.body.inspected_at, answers: {}, photos: {}, conclusion: '', notes: '', revision: 0,
    created_at: new Date().toISOString(), submitted_at: null, pdf_path: null, mail_status: 'none',
    mail_attempt_at: null, mail_recipient: null,
  };
  if (demo) {
    local.reports[report.id] = report;
    flush();
  } else await result(db.from('plaza_reports').insert(report));
  res.status(201).json(publicReport(report));
});
app.get('/api/reports/:id', async (req, res) => {
  const report = await readReport(req.params.id);
  visible(report, req.user);
  res.json(publicReport(report));
});
app.put('/api/reports/:id', async (req, res) => {
  const report = await readReport(req.params.id);
  requireOwner(report, req.user, true);
  if (req.body.revision !== report.revision) problem(409, 'Phiếu đã thay đổi. Tải lại trước khi sửa tiếp.');
  const updates = cleanForm(req.body, templates[report.shift]);
  const updated = await updateReport(report, { ...updates, revision: report.revision + 1 }, { submitted_at: null });
  if (!updated) problem(409, 'Phiếu đã thay đổi. Tải lại trước khi sửa tiếp.');
  res.json(publicReport(updated));
});
app.post('/api/reports/:id/photos/:item', async (req, res) => {
  const report = await readReport(req.params.id);
  requireOwner(report, req.user, true);
  if (req.body.revision !== report.revision) problem(409, 'Phiếu đã thay đổi. Tải lại trước khi sửa tiếp.');
  const id = req.params.item;
  const item = templates[report.shift].items.find(entry => entry.id === id);
  if (!item || !Object.hasOwn(item.choices, 'Error')) problem(422, 'Hạng mục không hỗ trợ ảnh lỗi.');
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(req.body.data);
  const bytes = match && Buffer.from(match[1], 'base64');
  if (!bytes || bytes.length < 4 || bytes.length > 8_388_608 || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) problem(422, 'Ảnh JPEG không hợp lệ hoặc vượt quá 8 MB.');
  const path = `${report.id}/${randomUUID()}.jpg`;
  await upload('plaza-photos', path, bytes, 'image/jpeg');
  const updated = await updateReport(report, {
    photos: { ...report.photos, [id]: path }, revision: report.revision + 1,
  }, { submitted_at: null });
  if (!updated) {
    await remove('plaza-photos', path);
    problem(409, 'Phiếu đã thay đổi. Tải lại trước khi sửa tiếp.');
  }
  if (report.photos[id]) await remove('plaza-photos', report.photos[id]).catch(console.error);
  res.json(publicReport(updated));
});
app.get('/api/reports/:id/photos/:item', async (req, res) => {
  const report = await readReport(req.params.id);
  visible(report, req.user);
  const item = req.params.item;
  if (!Object.hasOwn(report.photos, item) || (report.submitted_at && report.answers[item] !== 'Error')) {
    problem(404, 'Không tìm thấy ảnh.');
  }
  res.type('jpeg').send(await download('plaza-photos', report.photos[item]));
});
async function htmlFor(report) {
  const images = {};
  for (const [id, imagePath] of Object.entries(report.photos)) {
    if (report.answers[id] === 'Error') images[id] = 'data:image/jpeg;base64,' + (await download('plaza-photos', imagePath)).toString('base64');
  }
  return reportHtml(report, templates[report.shift], images);
}
app.get('/api/reports/:id/preview', async (req, res) => {
  const report = await readReport(req.params.id);
  visible(report, req.user);
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:").type('html').send(await htmlFor(report));
});
app.get('/api/reports/:id/pdf', async (req, res) => {
  const report = await readReport(req.params.id);
  if (req.user.role !== 'admin') requireOwner(report, req.user);
  if (!report.submitted_at) problem(409, 'PDF có sẵn sau khi nộp phiếu.');
  res.attachment(`Plaza-${report.inspected_at.slice(0, 10)}-${report.shift}.pdf`)
    .send(await download('plaza-pdfs', report.pdf_path));
});

async function sendMail(report) {
  if (report.mail_status === 'sent') return report;
  const attempt = new Date().toISOString();
  if (report.mail_status === 'sending' && Date.now() - Date.parse(report.mail_attempt_at) < 120_000) return report;
  const claimed = await updateReport(report, {
    mail_status: 'sending', mail_attempt_at: attempt,
  }, { mail_status: report.mail_status, mail_attempt_at: report.mail_attempt_at });
  if (!claimed) return readReport(report.id);
  let status = 'failed';
  try {
    if (!demo) {
      if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) throw new Error('Email service is not configured.');
      const pdf = await download('plaza-pdfs', report.pdf_path);
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `plaza-${report.id}-${report.mail_recipient}`,
        },
        body: JSON.stringify({
          from: process.env.MAIL_FROM, to: [report.mail_recipient],
          subject: `Plaza · Báo cáo ${templates[report.shift].label} · ${report.inspected_at.slice(0, 10)}`,
          text: `Báo cáo kiểm tra của ${report.owner_name}. Vui lòng xem PDF đính kèm.`,
          attachments: [{ filename: `Plaza-${report.id}.pdf`, content: pdf.toString('base64') }],
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`Email provider HTTP ${response.status}`);
    }
    status = 'sent';
  } catch (error) {
    console.error(error.message);
  }
  return await updateReport(claimed, { mail_status: status }, { mail_attempt_at: attempt }) || readReport(report.id);
}
app.post('/api/reports/:id/submit', async (req, res) => {
  const report = await readReport(req.params.id);
  requireOwner(report, req.user);
  if (report.submitted_at) return res.json(publicReport(report));
  requireOwner(report, req.user, true);
  if (req.body.revision !== report.revision) problem(409, 'Phiếu đã thay đổi. Tải lại trước khi nộp.');
  const missing = templates[report.shift].items.filter(item => !report.answers[item.id] ||
    (report.answers[item.id] === 'Error' && !report.photos[item.id]));
  if (missing.length) problem(422, 'Vui lòng hoàn thành kết quả và ảnh lỗi trước khi nộp.', missing.map(item => item.id));
  const path = `${report.id}/${randomUUID()}.pdf`;
  const pdf = await createPdf(await htmlFor(report));
  await upload('plaza-pdfs', path, pdf, 'application/pdf');
  const updated = await updateReport(report, {
    submitted_at: new Date().toISOString(), revision: report.revision + 1, pdf_path: path,
    mail_status: 'pending', mail_recipient: await recipient(),
  }, { submitted_at: null });
  if (!updated) {
    await remove('plaza-pdfs', path);
    problem(409, 'Phiếu đã thay đổi. Tải lại trước khi nộp.');
  }
  let delivery = updated;
  try { delivery = await sendMail(updated); }
  catch (error) { console.error(error); }
  res.json(publicReport(delivery));
});
app.post('/api/reports/:id/retry-mail', adminOnly, async (req, res) => {
  let report = await readReport(req.params.id);
  if (!report.submitted_at) problem(409, 'Phiếu chưa được nộp.');
  if (['pending', 'failed'].includes(report.mail_status)) {
    report = await updateReport(report, { mail_recipient: await recipient() },
      { mail_status: report.mail_status, mail_attempt_at: report.mail_attempt_at }) || await readReport(report.id);
  }
  res.json(publicReport(await sendMail(report)));
});
app.get('/api/admin/settings', adminOnly, async (req, res) => res.json({ recipient: await recipient() }));
app.put('/api/admin/settings', adminOnly, async (req, res) => {
  const email = String(req.body.recipient ?? '').trim();
  if (!emailPattern.test(email)) problem(422, 'Địa chỉ email không hợp lệ.');
  if (demo) { local.recipient = email; flush(); }
  else await result(db.from('plaza_settings').update({ recipient: email }).eq('id', 1));
  res.json({ recipient: email });
});
app.get('/api/admin/users', adminOnly, async (req, res) => {
  if (demo) return res.json(Object.values(local.profiles));
  const profiles = await result(db.from('plaza_profiles').select());
  const users = await Promise.all(profiles.map(async member => {
    const data = await result(db.auth.admin.getUserById(member.id));
    return { ...member, email: data.user.email };
  }));
  res.json(users);
});
app.post('/api/admin/users', adminOnly, async (req, res) => {
  const name = String(req.body.name ?? '').trim();
  const email = String(req.body.email ?? '').trim();
  const password = req.body.password;
  if (!name || name.length > 100 || !emailPattern.test(email) || typeof password !== 'string' || password.length < 10) {
    problem(422, 'Nhập họ tên, email hợp lệ và mật khẩu ít nhất 10 ký tự.');
  }
  if (demo) {
    if (Object.values(local.profiles).some(member => member.email === email)) problem(409, 'Email đã tồn tại.');
    const id = randomUUID();
    local.profiles[id] = { id, name, email, role: 'technician', active: true };
    flush();
  } else {
    const created = await result(db.auth.admin.createUser({ email, password, email_confirm: true }));
    try {
      await result(db.from('plaza_profiles').insert({ id: created.user.id, name, role: 'technician' }));
    } catch (error) {
      await db.auth.admin.deleteUser(created.user.id);
      throw error;
    }
  }
  res.sendStatus(204);
});
app.put('/api/admin/users/:id', adminOnly, async (req, res) => {
  const member = await profile(req.params.id);
  if (!member || member.role !== 'technician') problem(404, 'Không tìm thấy tài khoản kỹ thuật viên.');
  if (typeof req.body.active !== 'boolean') problem(422, 'Trạng thái không hợp lệ.');
  if (demo) { member.active = req.body.active; flush(); }
  else await result(db.from('plaza_profiles').update({ active: req.body.active }).eq('id', member.id));
  res.sendStatus(204);
});

app.use('/api', (req, res) => res.status(404).json({ message: 'Không tìm thấy chức năng.' }));
app.use(express.static(new URL('./public', import.meta.url).pathname));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (!error.status) console.error(error);
  res.status(error.status || 500).json({
    message: error.status && error.status < 500 ? error.message : 'Hệ thống gặp lỗi. Vui lòng thử lại.',
    details: error.details,
  });
});
app.listen(Number(process.env.PORT || 3000), '0.0.0.0');
