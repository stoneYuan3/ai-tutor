"use client";

/** Turns a Markdown, text, code or PDF file into plain text, inside the browser. The original never leaves the device. */
export async function readFile(file: File): Promise<{ name: string; content: string }> {
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} is over 25 MB. Try a smaller part of it.`);
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    let pages: string[];
    try {
      const { extractText, getDocumentProxy } = await import("unpdf");
      pages = (await extractText(await getDocumentProxy(new Uint8Array(await file.arrayBuffer())), { mergePages: false })).text;
    } catch { throw new Error(`${file.name} couldn't be opened. It may be damaged or protected by a password.`); }
    const content = pages.join("\n\n").trim();
    if (content.replace(/\s/g, "").length < 20) throw new Error(`${file.name} has no readable text, so it's probably a scan. Copy the text out and paste it instead.`);
    return { name: file.name, content: content.slice(0, 1_500_000) };
  }
  const content = await file.text();
  if (content.slice(0, 5000).includes("\u0000") || /^(image|audio|video)\//.test(file.type)) throw new Error(`${file.name} isn't a text file. Use Markdown, text, code or PDF.`);
  return { name: file.name, content: content.slice(0, 1_500_000) };
}
export const ACCEPT = ".md,.markdown,.txt,.pdf,text/*,application/pdf,application/json";
export const LONG_PASTE = 3000;
