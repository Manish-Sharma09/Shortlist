import { clean } from './text';

/** Read a resume file into plain text. PDF parsing loads pdf.js only when needed. */
export async function readResumeFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return pdfToText(file);
  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) {
    return clean(await file.text());
  }
  throw new Error('Upload a PDF or a .txt file. For Word files, save as PDF first.');
}

async function pdfToText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if (!('str' in item)) continue;
      text += item.str + (item.hasEOL ? '\n' : ' ');
    }
    pages.push(text);
  }
  await task.destroy();
  const out = clean(pages.join('\n\n'));
  if (out.length < 50) {
    throw new Error("This PDF has almost no readable text (it may be a scanned image). Paste your resume text instead.");
  }
  return out;
}
