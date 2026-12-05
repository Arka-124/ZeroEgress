/**
 * Goal-based entry points: people often know what they want ("make it smaller") before
 * they know which tool does it. Each goal lists the tools that achieve it, best first.
 */
export interface Goal {
  id: string;
  label: string;
  hint: string;
  /** Tool ids from the registry, best first. Unknown or locked ids are skipped. */
  tools: string[];
}

export const GOALS: Goal[] = [
  { id: 'smaller', label: 'Make it smaller', hint: 'Shrink a PDF, photo or video', tools: ['pdf:compress', 'images:form', 'universal', 'media:trimmer'] },
  { id: 'form', label: 'Fit an upload form', hint: 'Exam, visa and portal size rules', tools: ['images:form', 'pdf:compress', 'pdf:jpg-to-pdf'] },
  { id: 'safe', label: 'Share it safely', hint: 'See and remove what a file leaks', tools: ['privacy:xray', 'privacy:metadata', 'privacy:redact', 'pdf:protect'] },
  { id: 'editable', label: 'Make it editable', hint: 'PDF or scan back to Word, Excel or text', tools: ['pdf:pdf-to-word', 'pdf:ocr', 'pdf:pdf-to-excel', 'pdf:edit'] },
  { id: 'combine', label: 'Put files together', hint: 'Merge PDFs or turn photos into one PDF', tools: ['pdf:merge', 'pdf:jpg-to-pdf', 'pdf:organize', 'data:archives'] },
  { id: 'sign', label: 'Sign or fill it', hint: 'Signatures and form fields', tools: ['pdf:sign', 'pdf:forms', 'pdf:edit'] },
  { id: 'convert', label: 'Change the format', hint: '114 formats, both ways', tools: ['universal', 'pdf:word-to-pdf', 'pdf:pdf-to-jpg', 'documents:ebooks'] },
  { id: 'repeat', label: 'Do it every time', hint: 'Chain steps into a recipe', tools: ['workflows:builder'] },
];
