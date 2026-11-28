import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export async function extractTextFromUploadedFile(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<string> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return (text || '').trim();
  }

  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const res = await mammoth.extractRawText({ buffer });
    return (res.value || '').trim();
  }

  // Plain text, markdown, CSV, SRT, VTT, JSON
  return buffer.toString('utf8').trim();
}
