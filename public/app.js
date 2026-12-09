const root = document.querySelector('#app');
const apiOrigin = document.querySelector('meta[name="plaza-api"]').content;
const apiBase = apiOrigin ? new URL('/api', apiOrigin).href : '/api';
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const state = {
  token: sessionStorage.getItem('plaza-token'), refresh: sessionStorage.getItem('plaza-refresh'), user: null, demo: false,
  page: 'home', rows: [], report: null, filter: 'all', groups: new Set(), query: '',
};
const paths = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  file: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-5 2v4',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19m12-7a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  moon: 'M20.9 13.1A9 9 0 1 1 10.9 3.1a7 7 0 0 0 10 10Z',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  back: 'M20 12H5m6-6-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  calendar: 'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18',
  building: 'M4 21h16M7 21V8l5-4 5 4v13M10 11h.01M14 11h.01M10 15h.01M14 15h.01M11 21v-3h2v3',
  check: 'm5 12 4 4L19 6',
  logout: 'M10 5H4v14h6m4-3 4-4-4-4m-5 4h9',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 5 5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  chevron: 'm6 9 6 6 6-6',
};
const icon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const esc = (value = '') => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const dateLabel = (value) => {
  const [day, time] = value.split('T');
  return `${day.split('-').reverse().join('/')} · ${time}`;
};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const mailStatus = { sent: 'Đã gửi', failed: 'Gửi thất bại', pending: 'Chờ gửi', sending: 'Đang gửi', none: 'Chưa gửi' };
let templates, timeout, previewUrl;

function storeSession(token, refresh) {
  state.token = token;
  state.refresh = refresh;
  sessionStorage.setItem('plaza-token', token);
  if (refresh) sessionStorage.setItem('plaza-refresh', refresh);
  else sessionStorage.removeItem('plaza-refresh');
}
async function api(url, method = 'GET', body, format = 'json', retry = true) {
  const response = await fetch(apiBase + url, {
    method, headers: { Authorization: state.token ? 'Bearer ' + state.token : '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401 && retry && state.refresh && url !== '/login') {
    const { token, refresh } = await api('/session/refresh', 'POST', { refresh: state.refresh }, 'json', false);
    storeSession(token, refresh);
    return api(url, method, body, format, false);
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.message || 'Yêu cầu không thành công.'), { details: error.details, status: response.status });
  }
  if (response.status === 204) return null;
  return response[format]();
}
function notify(message, bad = false) {
  toast.textContent = message;
  toast.className = bad ? 'error' : '';
  toast.hidden = false;
  clearTimeout(timeout);
  timeout = setTimeout(() => { toast.hidden = true; }, 4300);
}
function action(label, name, glyph, style = 'secondary', data = '') {
  return `<button type="button" class="button ${style}" data-action="${name}" ${data}>${glyph ? icon(glyph, 17) : ''}${label}</button>`;
}
const brand = `<div class="brand"><span class="brand-symbol">${icon('building', 26)}</span><span><strong>Plaza</strong><small>KỸ THUẬT TÒA NHÀ</small></span></div>`;
const isAdmin = () => state.user.role === 'admin';
function navItem(page, label, glyph) {
  return `<button class="nav-item ${state.page === page || (page === 'reports' && state.page === 'report') ? 'selected' : ''}" data-action="nav" data-page="${page}">${icon(glyph, 19)} ${label}</button>`;
}
function render() {
  if (!state.user) {
    root.innerHTML = `<main class="login"><section class="login-card">${brand}<h1>Đăng nhập</h1><p>Hệ thống kiểm tra kỹ thuật tòa nhà Plaza</p>
      ${state.demo ? '<p class="demo-note">Môi trường dùng thử. Email được mô phỏng.</p><div class="stack"><button class="button primary" data-action="demo" data-role="technician">Kỹ thuật viên 1</button><button class="button secondary" data-action="demo" data-role="second">Kỹ thuật viên 2</button><button class="button secondary" data-action="demo" data-role="third">Kỹ thuật viên 3</button><button class="button secondary" data-action="demo" data-role="fourth">Kỹ thuật viên 4</button><button class="button secondary" data-action="demo" data-role="fifth">Kỹ thuật viên 5</button><button class="button secondary" data-action="demo" data-role="admin">Quản trị viên</button></div>' :
      '<form id="login-form" class="stack"><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Mật khẩu<input type="password" name="password" autocomplete="current-password" required></label><button class="button primary">Đăng nhập</button></form>'}
      </section></main>`;
    return;
  }
  const roleLabel = isAdmin() ? 'Quản trị viên' : 'Kỹ thuật viên';
  const initials = state.user.name.split(/\s+/).slice(-2).map(part => part[0]).join('');
  const pages = { home: 'Tổng quan', reports: 'Báo cáo', edit: 'Phiếu kiểm tra', report: 'Chi tiết báo cáo', users: 'Tài khoản', settings: 'Cấu hình email' };
  const content = { home: homeView, reports: reportsView, edit: editView, report: reportView, users: usersView, settings: settingsView };
  root.innerHTML = `<div class="layout">
    <aside class="sidebar">${brand}<nav>${navItem('home', 'Tổng quan', 'grid')}${navItem('reports', 'Báo cáo', 'file')}
    ${isAdmin() ? navItem('users', 'Tài khoản', 'users') + navItem('settings', 'Cấu hình email', 'settings') : ''}</nav>
    <div class="sidebar-bottom"><button class="nav-item" data-action="logout">${icon('logout',19)} Đăng xuất</button><div class="profile"><span class="avatar">${esc(initials)}</span><span><b>${esc(state.user.name)}</b><small>${roleLabel}</small></span></div></div></aside>
    <section class="workspace"><header class="top"><div class="trail">${icon('building',18)} <span>Plaza</span><span class="slash">/</span><b>${pages[state.page]}</b></div>
    <div class="top-right">${state.demo ? '<span class="demo-pill">Bản dùng thử</span>' : ''}<span class="today">${icon('calendar',16)} ${today().split('-').reverse().join('/')}</span></div></header>
    <main class="content">${content[state.page]()}</main></section></div>`;
}
function homeView() {
  const own = state.rows.filter(row => row.owner_id === state.user.id);
  const drafts = own.filter(row => !row.submitted_at);
  const submitted = state.rows.filter(row => row.submitted_at);
  const cards = ['morning','evening'].map((shift, index) => {
    const item = templates[shift];
    return `<section class="shift-card ${shift}"><div class="shift-top"><span class="shift-icon">${icon(index ? 'moon' : 'sun', 25)}</span><span class="time">${icon('clock',15)} ${item.time}</span></div>
      <h3>${item.label}</h3><p>${item.items.length} hạng mục kiểm tra</p>
      <button class="shift-action" data-action="new" data-shift="${shift}">Bắt đầu kiểm tra ${icon('arrow',17)}</button></section>`;
  }).join('');
  return `<header class="page-heading"><div><h1>Tổng quan</h1><p>Theo dõi phiếu kiểm tra và báo cáo kỹ thuật tòa nhà.</p></div>${isAdmin() ? '' : action('Lập phiếu', 'choose', 'plus', 'primary')}</header>
    ${isAdmin() ? '' : `<div class="section-heading"><h2>Kiểm tra theo ca</h2></div><div class="shift-grid">${cards}</div>`}
    <div class="section-heading"><h2>${isAdmin() ? 'Tình trạng báo cáo' : 'Phiếu kiểm tra gần đây'}</h2><button class="text-button" data-action="nav" data-page="reports">Xem tất cả ${icon('arrow',16)}</button></div>
    ${isAdmin() ? `<div class="stats"><div><strong>${submitted.length}</strong><span>Đã nộp</span></div><div><strong>${submitted.filter(row=>row.mail_status==='sent').length}</strong><span>Đã gửi email</span></div><div><strong>${submitted.filter(row=>row.mail_status==='failed').length}</strong><span>Gửi thất bại</span></div></div>` : ''}
    ${reportList((isAdmin() ? submitted : [...drafts, ...own.filter(row=>row.submitted_at)]).slice(0, 5))}`;
}
function reportList(rows) {
  if (!rows.length) return `<section class="empty"><span class="empty-icon">${icon('file',26)}</span><h3>Chưa có phiếu kiểm tra</h3><p>${isAdmin() ? 'Báo cáo sẽ xuất hiện khi kỹ thuật viên nộp phiếu.' : 'Chọn ca kiểm tra để lập phiếu đầu tiên.'}</p></section>`;
  return `<div class="list">${rows.map(row => `<button class="report-row" data-action="open" data-id="${row.id}">
    <span class="list-icon">${icon(row.shift === 'morning' ? 'sun' : 'moon',21)}</span>
    <span class="row-main"><b>${templates[row.shift].label}</b><small>${esc(row.owner_name)} · ${dateLabel(row.inspected_at)}</small></span>
    <span class="badge ${row.submitted_at ? 'success' : ''}">${row.submitted_at ? 'Đã nộp' : 'Bản nháp'}</span>${icon('arrow',17)}</button>`).join('')}</div>`;
}
function reportsView() {
  const rows = state.rows.filter(row => state.filter === 'all' || (state.filter === 'mine' && row.owner_id === state.user.id) ||
    (state.filter === 'submitted' && row.submitted_at) || (state.filter === 'drafts' && !row.submitted_at));
  const filters = isAdmin() ? [['all', 'Tất cả'], ['submitted', 'Đã nộp']] : [['all','Tất cả'],['mine','Phiếu của tôi'],['submitted','Đã nộp'],['drafts','Bản nháp']];
  return `<header class="page-heading"><div><h1>Báo cáo</h1><p>Xem phiếu kiểm tra theo quyền truy cập của bạn.</p></div>${action('Làm mới', 'refresh', null)}</header>
    <div class="tabs">${filters.map(([id, label]) => `<button class="${state.filter===id?'on':''}" data-action="filter" data-filter="${id}">${label}</button>`).join('')}</div>${reportList(rows)}`;
}
function itemRow(item, report) {
  const answer = report.answers[item.id];
  return `<div class="item ${state.invalid?.includes(item.id) ? 'invalid' : ''}" id="item-${item.id}">
    <fieldset><legend>${esc(item.label)}</legend><div class="options">${Object.keys(item.choices).map(choice =>
      `<label class="choice"><input type="radio" name="${item.id}" value="${esc(choice)}" ${choice === answer ? 'checked' : ''}><span>${esc(choice)}</span></label>`
    ).join('')}</div></fieldset>
    ${answer === 'Error' ? `<div class="evidence"><label class="attachment">${icon('camera',17)} ${report.photos[item.id] ? 'Thay ảnh lỗi' : 'Chụp ảnh lỗi'}<input type="file" accept="image/*" capture="environment" data-photo="${item.id}"></label>
    ${report.photos[item.id] ? `<button class="text-button" data-action="photo" data-item="${item.id}">Xem ảnh đã đính kèm</button>` : '<span class="required">Bắt buộc</span>'}</div>` : ''}</div>`;
}
function groupMarkup() {
  const report = state.report;
  const items = templates[report.shift].items;
  const key = state.query.toLocaleLowerCase('vi').trim();
  const filtered = items.filter(item => `${item.group} ${item.label}`.toLocaleLowerCase('vi').includes(key));
  const groups = Map.groupBy(filtered, item => item.group);
  return [...groups].map(([group, entries]) => `<details data-group="${esc(group)}" ${state.groups.has(group) || key ? 'open' : ''}>
    <summary><b>${esc(group)}</b><span><span class="group-count" data-count-group="${esc(group)}">${entries.filter(item=>report.answers[item.id]).length}/${entries.length}</span>${icon('chevron',17)}</span></summary>
    <div class="items">${entries.map(item => itemRow(item, report)).join('')}</div></details>`).join('') || '<p class="panel">Không tìm thấy hạng mục.</p>';
}
function editView() {
  const report = state.report;
  const template = templates[report.shift];
  const done = Object.keys(report.answers).length;
  return `<button class="text-button back" data-action="nav" data-page="reports">${icon('back',17)} Về danh sách phiếu</button>
    <header class="page-heading"><div><h1>Phiếu kiểm tra ${template.label.toLowerCase()}</h1><p>${esc(report.owner_name)} · Bản nháp</p></div></header>
    <div class="panel edit-meta"><label>Ngày giờ kiểm tra<input id="inspected-at" type="datetime-local" value="${report.inspected_at}" required></label>
    <div class="progress"><div><b>Tiến độ</b><span id="progress-count">${done}/${template.items.length} hạng mục</span></div>
    <progress id="progress" value="${done}" max="${template.items.length}"></progress></div></div>
    <div class="section-heading"><h2>Hạng mục kiểm tra</h2></div>
    <label class="search">${icon('search',19)}<input id="search-items" placeholder="Tìm tầng, khu vực hoặc thiết bị" value="${esc(state.query)}"></label>
    <div id="groups">${groupMarkup()}</div>
    <div class="panel notes"><label>Kết luận<textarea id="conclusion" maxlength="2000">${esc(report.conclusion)}</textarea></label>
    <label>Ghi chú<textarea id="notes" maxlength="2000">${esc(report.notes)}</textarea></label></div>
    <div class="edit-footer">${action('Lưu nháp','save',null)}${action('Xem trước báo cáo','preview','eye','primary')}</div>`;
}
function reportView() {
  const report = state.report;
  const canDownload = isAdmin() || report.owner_id === state.user.id;
  return `<button class="text-button back" data-action="nav" data-page="reports">${icon('back',17)} Về danh sách báo cáo</button>
    <header class="page-heading"><div><h1>Báo cáo ${templates[report.shift].label.toLowerCase()}</h1><p>${esc(report.owner_name)} · ${dateLabel(report.inspected_at)}</p></div><span class="badge success">Đã nộp</span></header>
    <section class="panel summary"><div><h2>Phiếu kiểm tra đã khóa</h2><p>Email báo cáo · <b>${mailStatus[report.mail_status]}${state.demo && report.mail_status === 'sent' ? ' (mô phỏng)' : ''}</b></p></div>
    <div class="buttons">${action('Xem báo cáo','preview','eye')}${canDownload ? action('Tải PDF','pdf','download','primary') : ''}${isAdmin() && report.mail_status !== 'sent' ? action('Gửi lại email','retry',null) : ''}</div></section>`;
}
function usersView() {
  return `<header class="page-heading"><div><h1>Tài khoản</h1><p>Quản lý quyền truy cập của kỹ thuật viên.</p></div>${action('Thêm kỹ thuật viên','new-user','plus','primary')}</header>
    <div class="list">${state.users.map(user => `<div class="report-row"><span class="list-icon">${icon('users',20)}</span><span class="row-main"><b>${esc(user.name)}</b><small>${esc(user.email)} · ${user.role === 'admin' ? 'Quản trị viên' : 'Kỹ thuật viên'}</small></span>
    <span class="badge ${user.active ? 'success' : ''}">${user.active ? 'Đang hoạt động' : 'Đã khóa'}</span>
    ${user.role !== 'admin' ? action(user.active ? 'Khóa' : 'Mở khóa','toggle-user',null,'secondary',`data-id="${esc(user.id)}" data-active="${user.active}"`) : ''}</div>`).join('')}</div>`;
}
function settingsView() {
  return `<header class="page-heading"><div><h1>Cấu hình email</h1><p>Địa chỉ nhận PDF khi kỹ thuật viên nộp phiếu.</p></div></header>
    <form id="settings-form" class="panel stack settings"><label>Email người nhận<input type="email" name="recipient" value="${esc(state.settings.recipient)}" required></label>
    <button class="button primary">Lưu cấu hình</button></form>`;
}
let busy = false;
let dirty = false;
async function run(fn, element) {
  if (busy) return;
  busy = true;
  if (element) element.disabled = true;
  const editor = state.page === 'edit' ? root.querySelector('.content') : null;
  if (editor) editor.inert = true;
  try { await fn(); }
  catch (error) {
    if (error.status === 401 && state.user) logout();
    notify(error.message, true);
  } finally {
    busy = false;
    if (element) element.disabled = false;
    if (editor) editor.inert = false;
  }
}
function logout() {
  state.token = null;
  state.refresh = null;
  sessionStorage.removeItem('plaza-refresh');
  state.user = null;
  state.report = null;
  dirty = false;
  sessionStorage.removeItem('plaza-token');
  if (dialog.open) dialog.close();
  render();
}
async function login(body) {
  const { token, refresh, user } = await api('/login', 'POST', body);
  storeSession(token, refresh);
  state.user = user;
  await navigate('home');
}
async function navigate(page) {
  if (state.page === 'edit' && dirty) await save();
  if (page === 'home' || page === 'reports') state.rows = await api('/reports');
  if (page === 'users') state.users = await api('/admin/users');
  if (page === 'settings') state.settings = await api('/admin/settings');
  state.page = page;
  render();
  window.scrollTo(0, 0);
}
function enterReport(report) {
  dirty = false;
  state.report = report;
  state.invalid = [];
  state.groups = new Set([templates[report.shift].items[0].group]);
  state.query = '';
  state.page = report.submitted_at ? 'report' : 'edit';
  render();
  window.scrollTo(0, 0);
}
function openDialog(title, body, wide = false) {
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = `<header><h2>${title}</h2><button class="close" aria-label="Đóng" data-action="close">×</button></header>${body}`;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener('close', () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  dialog.replaceChildren();
});
async function save() {
  const report = state.report;
  state.report = await api('/reports/' + report.id, 'PUT', report);
  dirty = false;
}
async function showPreview() {
  if (state.page === 'edit') await save();
  const html = await api('/reports/' + state.report.id + '/preview', 'GET', undefined, 'blob');
  previewUrl = URL.createObjectURL(html);
  openDialog('Xem trước báo cáo', `<iframe title="Bản xem trước báo cáo" sandbox src="${previewUrl}"></iframe>
    ${state.page === 'edit' ? `<footer>${action('Tiếp tục chỉnh sửa','close',null)}${action('Xác nhận nộp phiếu','submit','check','primary')}</footer>` : ''}`, true);
}
function updateProgress() {
  const report = state.report;
  const items = templates[report.shift].items;
  const count = Object.keys(report.answers).length;
  document.querySelector('#progress').value = count;
  document.querySelector('#progress-count').textContent = `${count}/${items.length} hạng mục`;
  const key = state.query.toLocaleLowerCase('vi').trim();
  for (const counter of document.querySelectorAll('[data-count-group]')) {
    const group = counter.dataset.countGroup;
    const filtered = items.filter(item => item.group === group &&
      `${item.group} ${item.label}`.toLocaleLowerCase('vi').includes(key));
    counter.textContent = `${filtered.filter(item=>report.answers[item.id]).length}/${filtered.length}`;
  }
}
async function submit() {
  try {
    const report = await api('/reports/' + state.report.id + '/submit', 'POST', { revision: state.report.revision });
    dialog.close();
    enterReport(report);
    notify('Đã nộp phiếu kiểm tra.');
  } catch (error) {
    if (error.details?.length) {
      dialog.close();
      state.invalid = error.details;
      state.query = '';
      const item = templates[state.report.shift].items.find(entry => entry.id === error.details[0]);
      state.groups.add(item.group);
      render();
      document.getElementById('item-' + item.id)?.scrollIntoView({ block: 'center' });
    }
    throw error;
  }
}
async function jpeg(file) {
  if (!file.type.startsWith('image/') || file.size > 30_000_000) throw new Error('Chọn ảnh có dung lượng dưới 30 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.83);
}
const actions = {
  demo: el => login({ demoRole: el.dataset.role }),
  logout: async () => { if (dirty) await save(); logout(); },
  nav: el => navigate(el.dataset.page),
  refresh: () => navigate('reports'),
  filter: el => { state.filter = el.dataset.filter; render(); },
  choose: () => openDialog('Chọn ca kiểm tra', `<div class="dialog-body buttons">${action('Ca sáng','new','sun','secondary','data-shift="morning"')}${action('Ca chiều','new','moon','secondary','data-shift="evening"')}</div>`),
  new: async el => {
    const shift = el.dataset.shift;
    const report = await api('/reports', 'POST', { shift, inspected_at: today() + 'T' + templates[shift].time });
    if (dialog.open) dialog.close();
    enterReport(report);
  },
  open: async el => enterReport(await api('/reports/' + el.dataset.id)),
  save: async () => { await save(); notify('Đã lưu bản nháp.'); },
  preview: showPreview,
  close: () => dialog.close(),
  submit,
  pdf: async () => {
    const file = await api('/reports/' + state.report.id + '/pdf', 'GET', undefined, 'blob');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `Plaza-${state.report.inspected_at.slice(0, 10)}-${state.report.shift}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  },
  photo: async el => {
    const photo = await api(`/reports/${state.report.id}/photos/${el.dataset.item}`, 'GET', undefined, 'blob');
    previewUrl = URL.createObjectURL(photo);
    openDialog('Ảnh lỗi đính kèm', `<img class="image-preview" src="${previewUrl}" alt="Ảnh lỗi đã đính kèm">`);
  },
  retry: async () => {
    state.report = await api('/reports/' + state.report.id + '/retry-mail', 'POST');
    render();
    notify('Trạng thái email · ' + mailStatus[state.report.mail_status], state.report.mail_status === 'failed');
  },
  'new-user': () => openDialog('Thêm kỹ thuật viên', `<form id="user-form" class="dialog-body stack"><label>Họ tên<input name="name" maxlength="100" required></label>
    <label>Email<input type="email" name="email" required></label><label>Mật khẩu<input type="password" name="password" minlength="10" required></label>
    <button class="button primary">Tạo tài khoản</button></form>`),
  'toggle-user': async el => {
    await api('/admin/users/' + el.dataset.id, 'PUT', { active: el.dataset.active !== 'true' });
    await navigate('users');
    notify('Đã cập nhật tài khoản.');
  },
};
document.addEventListener('click', event => {
  const el = event.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) run(() => actions[el.dataset.action](el), el);
});
document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const values = Object.fromEntries(new FormData(form));
  run(async () => {
    if (form.id === 'login-form') await login(values);
    if (form.id === 'settings-form') {
      state.settings = await api('/admin/settings', 'PUT', values);
      render();
      notify('Đã lưu địa chỉ nhận email.');
    }
    if (form.id === 'user-form') {
      await api('/admin/users', 'POST', values);
      dialog.close();
      await navigate('users');
      notify('Đã tạo tài khoản kỹ thuật viên.');
    }
  }, event.submitter);
});
document.addEventListener('toggle', event => {
  const group = event.target.dataset?.group;
  if (!group || state.query) return;
  if (event.target.open) state.groups.add(group);
  else state.groups.delete(group);
}, true);
document.addEventListener('input', event => {
  if (state.page !== 'edit') return;
  const el = event.target;
  if (el.id === 'search-items') {
    state.query = el.value;
    document.querySelector('#groups').innerHTML = groupMarkup();
    return;
  }
  const fields = { 'inspected-at': 'inspected_at', conclusion: 'conclusion', notes: 'notes' };
  if (Object.hasOwn(fields, el.id)) {
    state.report[fields[el.id]] = el.value;
    dirty = true;
  }
});
document.addEventListener('change', event => {
  if (state.page !== 'edit') return;
  const el = event.target;
  if (el.type === 'radio') {
    state.report.answers[el.name] = el.value;
    dirty = true;
    const item = templates[state.report.shift].items.find(entry => entry.id === el.name);
    const itemId = 'item-' + el.name;
    const focused = document.activeElement === el;
    document.getElementById(itemId).outerHTML = itemRow(item, state.report);
    if (focused) document.getElementById(itemId).querySelector('input:checked').focus({ preventScroll: true });
    updateProgress();
  }
  if (el.dataset.photo && el.files[0]) run(async () => {
    const data = await jpeg(el.files[0]);
    await save();
    const id = el.dataset.photo;
    state.report = await api(`/reports/${state.report.id}/photos/${id}`, 'POST', { data, revision: state.report.revision });
    const item = templates[state.report.shift].items.find(entry => entry.id === id);
    document.getElementById('item-' + id).outerHTML = itemRow(item, state.report);
    notify('Đã đính kèm ảnh lỗi.');
  }, el);
});
window.addEventListener('beforeunload', event => {
  if (dirty) event.preventDefault();
});
window.addEventListener('focus', () => {
  if (state.user && !busy && ['home', 'reports'].includes(state.page)) run(() => navigate(state.page));
});
async function init() {
  [templates, { demo: state.demo }] = await Promise.all([
    fetch('./checklists.json').then(response => response.json()),
    api('/config'),
  ]);
  if (state.token) {
    try {
      state.user = await api('/me');
      await navigate('home');
      return;
    } catch {
      logout();
    }
  }
  if (state.demo && !sessionStorage.getItem('plaza-demo-visited')) {
    sessionStorage.setItem('plaza-demo-visited', 'true');
    await login({ demoRole: 'technician' });
  } else render();
}
init().catch(error => { root.textContent = 'Không thể tải ứng dụng. ' + error.message; });
