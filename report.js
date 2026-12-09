import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const logo = readFileSync(new URL('./public/plaza-logo.jpg', import.meta.url)).toString('base64');

const escape = (value = '') => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export function reportHtml(report, template, images) {
  const marks = new Map();
  for (const item of template.items) {
    const answer = report.answers[item.id];
    if (answer) marks.set(item.choices[answer], item.show_value ? answer : '✓');
  }
  const table = template.rows.map(row => '<tr>' + row.map(([cell, label, rows, columns, fill]) =>
    `<td rowspan="${rows}" colspan="${columns}" class="f${fill} ${marks.has(cell) ? 'mark' : ''}">${escape(label)}${escape(marks.get(cell))}</td>`
  ).join('') + '</tr>').join('');
  const evidence = template.items.filter(item => images[item.id]).map(item =>
    `<figure><img src="${images[item.id]}"><figcaption>${escape(item.group)} · ${escape(item.label)}</figcaption></figure>`
  ).join('');
  const [date, time] = report.inspected_at.split('T');
  const inspected = date.split('-').reverse().join('/') + ' ' + time;
  return `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Checklist Plaza</title><style>
  @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:"DejaVu Sans",Arial,sans-serif;color:#141414;margin:0;font-size:11px; -webkit-print-color-adjust:exact;print-color-adjust:exact}
  h1{text-align:center;font-size:18px;margin:8px 0}h2{text-align:center;font-size:13px;margin:0}.headline{position:relative;min-height:44px}.logo{position:absolute;left:16%;top:0;width:44px;height:40px;object-fit:contain}header{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:10px 0;font-weight:bold}
  table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:7.4px;line-height:1.05}td{height:19px;border:1px solid #555;text-align:center;overflow-wrap:normal}
  td[colspan]:not([colspan="1"]){font-weight:600} .f4{background:#ebedf0}.f5{background:#d3d3d3}.f3{background:#333}.mark{font-weight:bold;background:#d6f0e5;color:#123f32;font-size:8px}
  .field{display:flex;gap:8px;padding:7px 0;border-bottom:1px solid #888;white-space:pre-wrap;overflow-wrap:anywhere}
  aside{break-before:page} .photos{display:flex;flex-wrap:wrap;gap:12px} figure{width:31%;margin:0;break-inside:avoid;border:1px solid #ccc;padding:8px} figure img{width:100%;height:145px;object-fit:contain} figcaption{margin-top:6px}
  </style><div class="headline"><img class="logo" alt="Central Plaza" src="data:image/jpeg;base64,${logo}"><h2>CÔNG TY LIÊN DOANH KHÁCH SẠN PLAZA</h2><h1>CHECK LIST</h1></div>
  <header><div>BỘ PHẬN: KỸ THUẬT TÒA NHÀ</div><div>${template.label.toUpperCase()}</div><div>THỜI GIAN: ${escape(inspected)}</div><div>NHÂN VIÊN: ${escape(report.owner_name)}</div></header>
  <table><colgroup>${'<col>'.repeat(40)}</colgroup>${table}</table>
  <div class="field"><b>Kết luận</b> ${escape(report.conclusion)}</div>
  <div class="field"><b>Ghi chú</b> ${escape(report.notes)}</div>
  ${evidence ? `<aside><h1>Phụ lục ảnh lỗi</h1><div class="photos">${evidence}</div></aside>` : ''}</html>`;
}

let browserPromise;
export async function createPdf(html) {
  browserPromise ??= puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    env: { ...process.env, XDG_CACHE_HOME: '/tmp/plaza-chromium-cache' },
  }).catch(error => {
    browserPromise = undefined;
    throw error;
  });
  const page = await (await browserPromise).newPage();
  try {
    await page.setJavaScriptEnabled(false);
    await page.setContent(html);
    return Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  } finally {
    await page.close();
  }
}
