// A certificate for one earned badge, drawn with PDFKit: no remote fonts or images, so it always renders.
// It states a process achievement and a date. It never mentions money, returns or broker names.
import PDFDocument from 'pdfkit';
import { createHash } from 'node:crypto';

const ACCENT = { Process: '#4f5bd5', Streaks: '#b7791f', Review: '#2f8f83', Community: '#b24a6a' };
const INK = '#1f1f1c', MUTED = '#5a5953', PAPER = '#f6f4ed';

export const certificateNumber = (uid, badgeKey) => 'LL-' + createHash('sha256').update(uid + ':' + badgeKey).digest('hex').slice(0, 10).toUpperCase();

export function certificatePdf({ uid, name, badge, earnedAt }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `Ledgerline certificate: ${badge.name}`, Author: 'Ledgerline' } });
  const chunks = [];
  const done = new Promise((resolve, reject) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const W = doc.page.width, H = doc.page.height, color = ACCENT[badge.category] ?? ACCENT.Process;
  doc.rect(0, 0, W, H).fill(PAPER);
  doc.lineWidth(3).strokeColor(color).rect(26, 26, W - 52, H - 52).stroke();
  doc.lineWidth(.8).strokeColor(color).rect(36, 36, W - 72, H - 72).stroke();
  for (const [x, y, dx, dy] of [[36, 36, 1, 1], [W - 36, 36, -1, 1], [36, H - 36, 1, -1], [W - 36, H - 36, -1, -1]]) {
    doc.lineWidth(2).moveTo(x + dx * 14, y + dy * 14).lineTo(x + dx * 54, y + dy * 14).moveTo(x + dx * 14, y + dy * 14).lineTo(x + dx * 14, y + dy * 54).stroke();
  }
  doc.fillColor(INK).font('Times-Roman').fontSize(22).text('Ledgerline', 0, 62, { align: 'center', width: W });
  doc.font('Helvetica-Bold').fontSize(10).fillColor(color).text('CERTIFICATE OF ACHIEVEMENT', 0, 94, { align: 'center', width: W, characterSpacing: 3 });
  // A Ledgerline seal: scalloped rosette, beaded ring and an emblem for the badge's category.
  const cx = W / 2, cy = 168;
  doc.save().fillColor(color).opacity(0.14);
  for (let i = 0; i < 24; i++) { const t = i * Math.PI / 12; doc.circle(cx + Math.cos(t) * 40, cy + Math.sin(t) * 40, 7).fill(); }
  doc.restore();
  doc.lineWidth(1.4).strokeColor(color).fillColor('#ffffff').circle(cx, cy, 38).fillAndStroke();
  doc.lineWidth(.7).circle(cx, cy, 33).stroke();
  doc.save().fillColor(color);
  for (let i = 0; i < 36; i++) { const t = i * Math.PI / 18; doc.circle(cx + Math.cos(t) * 35.5, cy + Math.sin(t) * 35.5, 1).fill(); }
  doc.restore();
  doc.save().translate(cx, cy).lineWidth(2).strokeColor(color).lineCap('round').lineJoin('round');
  const emblem = {
    Streaks: () => doc.path('M2 -20 L-9 3 H-1 L-4 20 L10 -4 H1 Z').stroke(),                // flame-bolt
    Process: () => doc.moveTo(-14, 0).lineTo(-4, 11).lineTo(15, -12).stroke(),                // check
    Review: () => doc.circle(-3, -3, 11).moveTo(5, 5).lineTo(15, 15).stroke(),                // lens
    Community: () => doc.circle(-8, -4, 6).circle(8, -4, 6).moveTo(-17, 15).quadraticCurveTo(0, -2, 17, 15).stroke(), // people
  }[badge.category] || (() => doc.circle(0, 0, 10).stroke());
  emblem();
  doc.restore();
  doc.fillColor(MUTED).font('Helvetica').fontSize(12).text('This certifies that', 0, 226, { align: 'center', width: W });
  let size = 40; const label = name || 'A Ledgerline member';
  doc.font('Times-Italic');
  while (size > 22 && doc.fontSize(size).widthOfString(label) > W - 200) size -= 2;
  doc.fillColor(INK).fontSize(size).text(label, 60, 248, { align: 'center', width: W - 120 });
  doc.moveTo(cx - 140, 304).lineTo(cx + 140, 304).lineWidth(.8).strokeColor(color).stroke();
  doc.fillColor(MUTED).font('Helvetica').fontSize(12).text('has earned', 0, 316, { align: 'center', width: W });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(26).text(badge.name, 60, 338, { align: 'center', width: W - 120 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(12).text(badge.description, 120, 378, { align: 'center', width: W - 240 });
  const date = new Date(earnedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text('Earned on ' + date, 0, 432, { align: 'center', width: W });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('Certificate no. ' + certificateNumber(uid, badge.key), 0, 476, { align: 'center', width: W });
  doc.fontSize(9).text('Ledgerline scores how you trade, not what you make. This certificate is for the habit shown above.', 0, 494, { align: 'center', width: W });
  doc.end();
  return done;
}
