import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Skills are instructions the chat follows when they fit, kept as skills/<name>/SKILL.md.
 * Edit one to change how the assistant works, or add a folder to teach it something new. One marked "chat: false" is only used where the app asks for it by name.
 */
export async function loadSkills(values: Record<string, string>, only?: string) {
  const root = path.join(/* turbopackIgnore: true */ process.cwd(), "skills");
  const names = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && (!only || e.name === only)).map((e) => e.name).sort();
  const skills = await Promise.all(names.map(async (name) => {
    const file = await readFile(path.join(root, name, "SKILL.md"), "utf8").catch(() => "");
    const [, header = "", body = file] = file.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/) ?? [];
    const when = header.match(/^description:\s*(.+)$/m)?.[1] ?? "";
    if (!only && /^chat:\s*false\s*$/m.test(header)) return "";
    return body.trim() && `<skill name="${name}">\nWhen: ${when}\n\n${body.trim().replace(/\{\{(\w+)\}\}/g, (all, key) => values[key] ?? all)}\n</skill>`;
  }));
  return skills.filter(Boolean).join("\n\n");
}
