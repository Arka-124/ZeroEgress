/** Rough file families, used to suggest tools for dropped or pasted files. */
export type FileKind =
  | 'pdf'
  | 'image'
  | 'svg'
  | 'video'
  | 'audio'
  | 'doc'
  | 'slides'
  | 'sheet'
  | 'ebook'
  | 'html'
  | 'text'
  | 'data'
  | 'archive'
  | 'font'
  | 'cad'
  | 'raw'
  | 'other';

const BY_EXT: Record<string, FileKind> = {
  pdf: 'pdf',
  svg: 'svg',
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', gif: 'image', bmp: 'image', tif: 'image', tiff: 'image',
  heic: 'image', heif: 'image', avif: 'image', ico: 'image', psd: 'image', jxl: 'image',
  mp4: 'video', mov: 'video', mkv: 'video', webm: 'video', avi: 'video', m4v: 'video', wmv: 'video', flv: 'video', '3gp': 'video',
  mp3: 'audio', wav: 'audio', ogg: 'audio', oga: 'audio', flac: 'audio', m4a: 'audio', aac: 'audio', opus: 'audio', wma: 'audio',
  docx: 'doc', doc: 'doc', odt: 'doc', rtf: 'doc',
  pptx: 'slides', ppt: 'slides', odp: 'slides', key: 'slides',
  xlsx: 'sheet', xls: 'sheet', ods: 'sheet', csv: 'sheet', tsv: 'sheet',
  epub: 'ebook', mobi: 'ebook', fb2: 'ebook', azw3: 'ebook',
  html: 'html', htm: 'html', md: 'html', markdown: 'html',
  txt: 'text', log: 'text',
  json: 'data', yaml: 'data', yml: 'data', xml: 'data', toml: 'data',
  zip: 'archive', '7z': 'archive', rar: 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive', xz: 'archive',
  ttf: 'font', otf: 'font', woff: 'font', woff2: 'font',
  dxf: 'cad', dwg: 'cad', stl: 'cad', obj: 'cad',
  cr2: 'raw', cr3: 'raw', nef: 'raw', arw: 'raw', dng: 'raw', orf: 'raw', rw2: 'raw', raf: 'raw',
};

export const KIND_LABEL: Record<FileKind, string> = {
  pdf: 'PDF', image: 'Image', svg: 'SVG', video: 'Video', audio: 'Audio', doc: 'Document', slides: 'Slides',
  sheet: 'Spreadsheet', ebook: 'eBook', html: 'Web / Markdown', text: 'Text', data: 'Data', archive: 'Archive',
  font: 'Font', cad: 'CAD', raw: 'Camera RAW', other: 'File',
};

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

export function fileKind(file: Pick<File, 'name' | 'type'>): FileKind {
  const ext = extensionOf(file.name);
  if (BY_EXT[ext]) return BY_EXT[ext];
  const t = file.type || '';
  if (t === 'application/pdf') return 'pdf';
  if (t === 'image/svg+xml') return 'svg';
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('text/')) return 'text';
  return 'other';
}

/** The kinds present, most common first. */
export function kindsOf(files: File[]): FileKind[] {
  const counts = new Map<FileKind, number>();
  for (const f of files) {
    const k = fileKind(f);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}
