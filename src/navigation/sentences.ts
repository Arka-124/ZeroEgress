/**
 * The home sentence: "I want to <verb> this <noun>." Each verb offers the nouns that make
 * sense for it, and each pair lists the tools that do the job, best first. Ids that the
 * registry does not know are skipped, so a renamed tool never breaks the sentence.
 */
export interface SentenceVerb {
  id: string;
  /** The word shown in the sentence. */
  word: string;
  nouns: { word: string; tools: string[] }[];
}

export const SENTENCE_VERBS: SentenceVerb[] = [
  {
    id: 'shrink',
    word: 'shrink',
    nouns: [
      { word: 'PDF', tools: ['pdf:compress', 'images:form', 'pdf:grayscale'] },
      { word: 'photo', tools: ['images:form', 'universal', 'privacy:metadata'] },
      { word: 'video', tools: ['universal', 'media:trimmer', 'media:gif_frames'] },
    ],
  },
  {
    id: 'convert',
    word: 'convert',
    nouns: [
      { word: 'file', tools: ['universal', 'documents:ebooks', 'data:structured'] },
      { word: 'PDF', tools: ['pdf:pdf-to-word', 'pdf:pdf-to-jpg', 'pdf:pdf-to-excel'] },
      { word: 'photo', tools: ['universal', 'pdf:jpg-to-pdf', 'images:vector_svgo'] },
      { word: 'document', tools: ['pdf:word-to-pdf', 'documents:ebooks', 'universal'] },
    ],
  },
  {
    id: 'clean',
    word: 'clean',
    nouns: [
      { word: 'file', tools: ['privacy:xray', 'privacy:metadata', 'privacy:hash_audit'] },
      { word: 'PDF', tools: ['privacy:xray', 'privacy:redact', 'pdf:metadata'] },
      { word: 'photo', tools: ['privacy:metadata', 'privacy:xray', 'images:watermark'] },
    ],
  },
  {
    id: 'sign',
    word: 'sign',
    nouns: [
      { word: 'PDF', tools: ['pdf:sign', 'pdf:forms', 'pdf:protect'] },
      { word: 'form', tools: ['pdf:forms', 'pdf:sign', 'images:form'] },
    ],
  },
  {
    id: 'merge',
    word: 'merge',
    nouns: [
      { word: 'PDF', tools: ['pdf:merge', 'pdf:organize', 'pdf:split'] },
      { word: 'scan', tools: ['pdf:jpg-to-pdf', 'pdf:scan-to-pdf', 'pdf:merge'] },
    ],
  },
  {
    id: 'edit',
    word: 'edit',
    nouns: [
      { word: 'PDF', tools: ['pdf:edit', 'pdf:organize', 'pdf:page-numbers'] },
      { word: 'scan', tools: ['pdf:ocr', 'pdf:pdf-to-word', 'pdf:edit'] },
      { word: 'video', tools: ['media:trimmer', 'media:gif_frames', 'universal'] },
    ],
  },
  {
    id: 'lock',
    word: 'lock',
    nouns: [
      { word: 'PDF', tools: ['pdf:protect', 'privacy:redact', 'pdf:watermark'] },
      { word: 'file', tools: ['data:archives', 'privacy:hash_audit', 'privacy:xray'] },
    ],
  },
];

export type HomeView = 'sentence' | 'grid';
const VIEW_KEY = 'zeroegress-home-view';

/** The sentence is the default; the grid is remembered once chosen. */
export function getHomeView(): HomeView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'sentence';
  } catch {
    return 'sentence';
  }
}

export function setHomeView(view: HomeView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    /* storage blocked: the choice just won't persist */
  }
}
