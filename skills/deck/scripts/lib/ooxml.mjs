// Read-only views into an existing .pptx/.potx: its theme (colours + fonts as
// CSS tokens) and its content (titles, text, notes, media) for conversion work.
import JSZip from 'jszip';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unxml = (s) => s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (_, n, d, h) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ENT[n.toLowerCase()]));
const texts = (xml) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unxml(m[1]));

/** Paragraph strings of one shape or slide XML chunk. */
export function paragraphs(xml) {
  return [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((m) => texts(m[1]).join('')).filter((t) => t.trim());
}

const SLOTS = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink'];

export function parseTheme(xml) {
  const colors = {};
  for (const slot of SLOTS) {
    const m = new RegExp(`<a:${slot}>([\\s\\S]*?)</a:${slot}>`).exec(xml);
    const v = m && (/srgbClr val="([0-9A-Fa-f]{6})"/.exec(m[1]) || /lastClr="([0-9A-Fa-f]{6})"/.exec(m[1]));
    if (v) colors[slot] = `#${v[1].toLowerCase()}`;
  }
  const font = (kind) => /<a:latin typeface="([^"]*)"/.exec((new RegExp(`<a:${kind}Font>([\\s\\S]*?)</a:${kind}Font>`).exec(xml) || [])[1] || '')?.[1] || null;
  return { name: /<a:theme [^>]*name="([^"]*)"/.exec(xml)?.[1] || null, colors, fonts: { major: font('major'), minor: font('minor') } };
}

export function themeCss({ colors: c, fonts: f }) {
  const lines = [':root {'];
  const put = (k, v) => v && lines.push(`  ${k}: ${v};`);
  put('--ink', c.dk1); put('--paper', c.lt1); put('--ink-2', c.dk2); put('--paper-2', c.lt2); put('--link', c.hlink);
  for (let k = 1; k <= 6; k++) { put(`--accent-${k}`, c[`accent${k}`]); put(`--chart-${k}`, c[`accent${k}`] && `var(--accent-${k})`); }
  put('--font-display', f.major && `"${f.major}", Georgia, serif`);
  put('--font-body', f.minor && `"${f.minor}", "Segoe UI", sans-serif`);
  lines.push('}');
  return lines.join('\n');
}

export async function readTheme(buf) {
  const zip = await JSZip.loadAsync(buf);
  const name = Object.keys(zip.files).filter((f) => /^ppt\/theme\/theme\d+\.xml$/.test(f)).sort()[0];
  if (!name) throw Object.assign(new Error('no ppt/theme/theme*.xml in this file'), { code: 'BAD_INPUT' });
  return parseTheme(await zip.file(name).async('string'));
}

function rels(xml, base) {
  const out = {};
  for (const m of xml.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/?>/g)) {
    const target = m[2].startsWith('/') ? m[2].slice(1) : new URL(m[2], `http://x/${base}`).pathname.slice(1);
    out[m[1]] = { target, type: /Type="([^"]+)"/.exec(m[0])?.[1] || '' };
  }
  return out;
}

/** Slides in presentation order: { n, title, paragraphs, notes, media: [zip paths] }. */
export async function readDeck(buf) {
  const zip = await JSZip.loadAsync(buf);
  const read = (p) => zip.file(p)?.async('string') ?? Promise.resolve('');
  const presRels = rels(await read('ppt/_rels/presentation.xml.rels'), 'ppt/presentation.xml');
  const order = [...(await read('ppt/presentation.xml')).matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map((m) => presRels[m[1]]?.target).filter(Boolean);
  const slides = [];
  for (const [i, path] of order.entries()) {
    const xml = await read(path);
    const r = rels(await read(path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels')), path);
    const shapes = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]);
    const titleShape = shapes.find((s) => /<p:ph [^>]*type="(ctrTitle|title)"/.test(s));
    const notesRel = Object.values(r).find((x) => x.type.endsWith('/notesSlide'));
    const notesXml = notesRel ? await read(notesRel.target) : '';
    const notesBody = [...notesXml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]).filter((s) => /<p:ph [^>]*type="body"/.test(s));
    slides.push({
      n: i + 1, title: titleShape ? paragraphs(titleShape).join(' ') : null,
      paragraphs: shapes.filter((s) => s !== titleShape).flatMap(paragraphs), notes: notesBody.flatMap(paragraphs).join('\n'),
      media: Object.values(r).filter((x) => x.type.endsWith('/image')).map((x) => x.target),
    });
  }
  return { slides, zip };
}
