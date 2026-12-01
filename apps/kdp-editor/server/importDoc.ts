import WordExtractor from "word-extractor";
import { plainTextToMarkdown } from "./manuscriptText";

export async function importDocBuffer(buffer: Buffer): Promise<{ markdown: string; messages: string[] }> {
  const extractor = new WordExtractor();
  const document = await extractor.extract(buffer);
  const body = document.getBody();
  if (!body.trim()) throw new Error("This Word document has no readable text.");
  return {
    markdown: plainTextToMarkdown(body),
    messages: ["Imported text from a legacy Word (.doc) file. Images and styling were not carried over; save as .docx to keep them."]
  };
}
