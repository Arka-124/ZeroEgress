import { zipSync, strToU8 } from 'fflate';
import { escapeXml } from './markup.ts';
import { blocksToXhtml, runsText, DOCUMENT_CSS, type Block, type DocModel, type ImageBlock } from './docModel.ts';

interface Chapter {
  title: string;
  blocks: Block[];
}

/** Splits the document at its top-level headings (h1, or h2 when there is no h1). */
function splitChapters(model: DocModel): Chapter[] {
  const levels = model.blocks.filter((b) => b.type === 'heading').map((b) => (b.type === 'heading' ? b.level : 9));
  const splitLevel = levels.length ? Math.min(...levels, 2) : 0;
  const chapters: Chapter[] = [];
  let current: Chapter = { title: model.title || 'Start', blocks: [] };
  for (const block of model.blocks) {
    if (splitLevel && block.type === 'heading' && block.level <= splitLevel) {
      if (current.blocks.length) chapters.push(current);
      current = { title: runsText(block.runs).trim() || `Chapter ${chapters.length + 1}`, blocks: [] };
    }
    if (block.type !== 'pagebreak') current.blocks.push(block);
  }
  if (current.blocks.length || !chapters.length) chapters.push(current);
  return chapters;
}

function uuid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Builds a valid EPUB 3 package (with an EPUB 2 NCX for older readers). */
export function docModelToEpub(model: DocModel, opts: { language?: string } = {}): Uint8Array {
  const title = model.title || 'Untitled';
  const author = model.author || 'Unknown';
  const lang = opts.language || 'en';
  const id = `urn:uuid:${uuid()}`;
  const chapters = splitChapters(model);
  const images: { name: string; img: ImageBlock }[] = [];
  const imageNames = new Map<ImageBlock, string>();

  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    // The mimetype entry must come first and be stored uncompressed.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
        `<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    ),
    'OEBPS/style.css': strToU8(DOCUMENT_CSS.replace(/max-width:46em;margin:2em auto;padding:0 1em;/, '')),
  };

  chapters.forEach((chapter, i) => {
    const body = blocksToXhtml(chapter.blocks, (img) => {
      let name = imageNames.get(img);
      if (!name) {
        name = `images/img${images.length + 1}.${img.mime === 'image/png' ? 'png' : 'jpg'}`;
        imageNames.set(img, name);
        images.push({ name, img });
      }
      return name;
    });
    files[`OEBPS/chapter${i + 1}.xhtml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">` +
        `<head><meta charset="utf-8"/><title>${escapeXml(chapter.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>\n${body}\n</body></html>`
    );
  });
  for (const { name, img } of images) files[`OEBPS/${name}`] = img.data;

  const nav =
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">` +
    `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>` +
    chapters.map((c, i) => `<li><a href="chapter${i + 1}.xhtml">${escapeXml(c.title)}</a></li>`).join('') +
    `</ol></nav></body></html>`;
  files['OEBPS/nav.xhtml'] = strToU8(nav);

  const ncx =
    `<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head>` +
    `<docTitle><text>${escapeXml(title)}</text></docTitle><navMap>` +
    chapters
      .map((c, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(c.title)}</text></navLabel><content src="chapter${i + 1}.xhtml"/></navPoint>`)
      .join('') +
    `</navMap></ncx>`;
  files['OEBPS/toc.ncx'] = strToU8(ncx);

  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
    ...chapters.map((_, i) => `<item id="c${i + 1}" href="chapter${i + 1}.xhtml" media-type="application/xhtml+xml"/>`),
    ...images.map((im, i) => `<item id="img${i + 1}" href="${im.name}" media-type="${im.img.mime}"/>`),
  ].join('');
  const opf =
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${id}</dc:identifier><dc:title>${escapeXml(title)}</dc:title>` +
    `<dc:creator>${escapeXml(author)}</dc:creator><dc:language>${lang}</dc:language><meta property="dcterms:modified">${modified}</meta></metadata>` +
    `<manifest>${manifest}</manifest><spine toc="ncx">${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`;
  files['OEBPS/content.opf'] = strToU8(opf);

  return zipSync(files);
}
