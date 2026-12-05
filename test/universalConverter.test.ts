import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  normalizeExtension,
  detectSourceCategory,
  getCompatibleOutputCategories,
  getDefaultTargetFormat,
  ALL_CATEGORIES,
  FORMAT_CATALOG,
} from '../src/engine/formatRegistry.ts';

describe('Universal Format Registry & Smart Compatibility Matrix', () => {
  it('correctly normalizes file extensions across cases and multi-part extensions', () => {
    assert.strictEqual(normalizeExtension('photo.PNG'), 'png');
    assert.strictEqual(normalizeExtension('.hidden.tar.gz'), 'tar.gz');
    assert.strictEqual(normalizeExtension('document.PDF'), 'pdf');
    assert.strictEqual(normalizeExtension('audio.sample.FLAC'), 'flac');
    assert.strictEqual(normalizeExtension('no_ext'), '');
    assert.strictEqual(normalizeExtension('.'), '');
  });

  it('detects source category accurately from filenames and MIME types', () => {
    // Video
    assert.strictEqual(detectSourceCategory('clip.mp4'), 'Video');
    assert.strictEqual(detectSourceCategory('clip.mkv'), 'Video');
    assert.strictEqual(detectSourceCategory('movie.avi'), 'Video');
    assert.strictEqual(detectSourceCategory('unknown_file', 'video/webm'), 'Video');

    // Audio
    assert.strictEqual(detectSourceCategory('track.mp3'), 'Audio');
    assert.strictEqual(detectSourceCategory('voice.wav'), 'Audio');
    assert.strictEqual(detectSourceCategory('sound.flac'), 'Audio');
    assert.strictEqual(detectSourceCategory('unknown_file', 'audio/aac'), 'Audio');

    // Image
    assert.strictEqual(detectSourceCategory('image.png'), 'Image');
    assert.strictEqual(detectSourceCategory('photo.jpeg'), 'Image');
    assert.strictEqual(detectSourceCategory('picture.webp'), 'Image');
    assert.strictEqual(detectSourceCategory('unknown_file', 'image/avif'), 'Image');

    // Document
    assert.strictEqual(detectSourceCategory('paper.pdf'), 'Document');
    assert.strictEqual(detectSourceCategory('document.docx'), 'Document');
    assert.strictEqual(detectSourceCategory('readme.md'), 'Document');
    assert.strictEqual(detectSourceCategory('notes.txt'), 'Document');

    // Spreadsheet
    assert.strictEqual(detectSourceCategory('sheet.xlsx'), 'Spreadsheet');
    assert.strictEqual(detectSourceCategory('data.csv'), 'Spreadsheet');
    assert.strictEqual(detectSourceCategory('records.ods'), 'Spreadsheet');

    // Vector
    assert.strictEqual(detectSourceCategory('logo.svg'), 'Vector');
    assert.strictEqual(detectSourceCategory('cad.dxf'), 'Vector');

    // Font
    assert.strictEqual(detectSourceCategory('font.ttf'), 'Font');
    assert.strictEqual(detectSourceCategory('font.woff2'), 'Font');

    // Ebook
    assert.strictEqual(detectSourceCategory('book.epub'), 'Ebook');

    // Archive
    assert.strictEqual(detectSourceCategory('bundle.zip'), 'Archive');
    assert.strictEqual(detectSourceCategory('bundle.tar.gz'), 'Archive');
    assert.strictEqual(detectSourceCategory('bundle.7z'), 'Archive');
  });

  it('generates cross-category compatibility matrix for inter-type conversions', () => {
    const keys = (name: string) => Object.keys(getCompatibleOutputCategories(name)).sort();

    // Video: transcode, extract audio, stills/GIF, or pack
    const videoTargets = getCompatibleOutputCategories('movie.mp4');
    assert.deepStrictEqual(keys('movie.mp4'), ['Archive', 'Audio', 'Image', 'Video']);
    assert.ok(videoTargets.Video?.includes('WEBM') && !videoTargets.Video.includes('MP4'), 'never offers the source format');
    assert.ok(videoTargets.Audio?.includes('MP3') && videoTargets.Audio.includes('OPUS'));
    assert.ok(videoTargets.Image?.includes('GIF'));

    assert.deepStrictEqual(keys('song.mp3'), ['Archive', 'Audio', 'Video']);
    assert.ok(getCompatibleOutputCategories('song.mp3').Audio?.includes('AIFF'));

    // Images: real encoders for every listed format
    const imgTargets = getCompatibleOutputCategories('photo.png');
    assert.deepStrictEqual(keys('photo.png'), ['Archive', 'Document', 'Image', 'Vector']);
    for (const f of ['WEBP', 'JPG', 'GIF', 'BMP', 'ICO', 'TIFF', 'AVIF']) assert.ok(imgTargets.Image?.includes(f), f);
    assert.ok(!imgTargets.Image?.includes('PNG'));
    assert.ok(getCompatibleOutputCategories('scan.tif').Image?.includes('PNG'));
    assert.ok(getCompatibleOutputCategories('layers.psd').Document?.includes('PDF'));
    assert.ok(getCompatibleOutputCategories('raw.nef').Image?.includes('JPG'));

    // PDF: documents, Excel, PowerPoint, images, e-books
    const pdfTargets = getCompatibleOutputCategories('book.pdf');
    assert.deepStrictEqual(keys('book.pdf'), ['Archive', 'Document', 'Ebook', 'Image', 'Presentation', 'Spreadsheet']);
    assert.deepStrictEqual(pdfTargets.Spreadsheet, ['XLSX']);
    assert.deepStrictEqual(pdfTargets.Presentation, ['PPTX']);
    assert.ok(pdfTargets.Document?.includes('DOCX'));
    assert.ok(pdfTargets.Ebook?.includes('EPUB') && pdfTargets.Ebook.includes('CBZ'));

    // Office & e-books
    assert.ok(getCompatibleOutputCategories('report.docx').Ebook?.includes('EPUB'));
    assert.ok(!getCompatibleOutputCategories('report.docx').Document?.includes('DOCX'));
    assert.deepStrictEqual(getCompatibleOutputCategories('slides.pptx').Document, ['PDF', 'DOCX', 'HTML', 'MD', 'TXT']);
    assert.ok(getCompatibleOutputCategories('novel.mobi').Ebook?.includes('EPUB'));
    assert.deepStrictEqual(getCompatibleOutputCategories('comic.cbr').Document, ['PDF']);

    // Formats that can only be recognised are offered as archives, never fake conversions
    assert.deepStrictEqual(keys('legacy.doc'), ['Archive']);
    assert.deepStrictEqual(keys('legacy.xls'), ['Archive']);
    assert.deepStrictEqual(keys('art.eps'), ['Archive']);

    // SVG, spreadsheets, fonts
    assert.deepStrictEqual(keys('vector.svg'), ['Archive', 'Document', 'Image', 'Vector']);
    const sheetTargets = getCompatibleOutputCategories('table.xlsx');
    assert.deepStrictEqual(keys('table.xlsx'), ['Archive', 'Document', 'Spreadsheet']);
    assert.ok(sheetTargets.Spreadsheet?.includes('CSV') && !sheetTargets.Spreadsheet.includes('XLS'));
    assert.deepStrictEqual(getCompatibleOutputCategories('font.ttf').Font, ['OTF', 'WOFF', 'WOFF2']);

    // Archives repack through 7-Zip
    const zipTargets = getCompatibleOutputCategories('bundle.zip');
    assert.deepStrictEqual(Object.keys(zipTargets), ['Archive']);
    assert.ok(zipTargets.Archive?.includes('7Z') && zipTargets.Archive.includes('TAR.GZ') && !zipTargets.Archive.includes('ZIP'));
    assert.ok(getCompatibleOutputCategories('backup.rar').Archive?.includes('ZIP'));
    assert.strictEqual(normalizeExtension('x.tar.xz'), 'tar.xz');
  });

  it('returns intelligent default target format for any uploaded file', () => {
    assert.strictEqual(getDefaultTargetFormat('video.mp4'), 'WEBM');
    assert.strictEqual(getDefaultTargetFormat('video.mkv'), 'MP4');
    assert.strictEqual(getDefaultTargetFormat('audio.mp3'), 'WAV');
    assert.strictEqual(getDefaultTargetFormat('audio.wav'), 'MP3');
    assert.strictEqual(getDefaultTargetFormat('photo.png'), 'WEBP');
    assert.strictEqual(getDefaultTargetFormat('photo.webp'), 'PNG');
    assert.strictEqual(getDefaultTargetFormat('doc.pdf'), 'PNG');
    assert.strictEqual(getDefaultTargetFormat('doc.docx'), 'PDF');
    assert.strictEqual(getDefaultTargetFormat('table.csv'), 'XLSX');
    assert.strictEqual(getDefaultTargetFormat('table.xlsx'), 'CSV');
    assert.strictEqual(getDefaultTargetFormat('logo.svg'), 'PNG');
    assert.strictEqual(getDefaultTargetFormat('font.woff2'), 'TTF');
    assert.strictEqual(getDefaultTargetFormat('novel.epub'), 'PDF');
    assert.strictEqual(getDefaultTargetFormat('backup.zip'), 'TAR.GZ');
  });

  it('validates ALL_CATEGORIES catalog integrity', () => {
    assert.strictEqual(ALL_CATEGORIES.length, 10);
    for (const cat of ALL_CATEGORIES) {
      assert.ok(Array.isArray(FORMAT_CATALOG[cat]), `Missing catalog array for category: ${cat}`);
      assert.ok(FORMAT_CATALOG[cat].length > 0, `Empty catalog array for category: ${cat}`);
    }
  });
});
