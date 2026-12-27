export const text = value => String(value ?? '');
export const esc = value => text(value).replace(/[&<>"']/g, ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[ch]);
export function fileAt(paper, index) {
  if (index && typeof index === 'object') return index;
  if (index == null || index === '' || !Number.isInteger(+index) || +index < 0) return null;
  return paper.files?.[+index] ?? null;
}
export function localUrl(raw, prefix = '/') {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\\')) return '';
  try {
    const url = new URL(raw, location.origin + '/');
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol) || url.username || url.password ||
        !url.pathname.startsWith(prefix) || url.pathname.startsWith('//')) return '';
    return url.pathname + url.search + url.hash;
  } catch { return ''; }
}
export const fileUrl = file => localUrl(file?.url);
export const linkAttrs = url => `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`;
export function pdfUrl(file, page) {
  const url = fileUrl(file);
  return url ? `${url.split('#')[0]}#page=${Math.max(1, Math.floor(Number(page)) || 1)}&view=FitH` : '';
}
