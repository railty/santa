import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./config.js";

const PROMPTS_DIR = path.join(REPO_ROOT, "prompts");

export function loadPrompt(
  filename: string,
  vars: Record<string, string> = {},
  options: { singleLine?: boolean } = {},
): string {
  const filePath = path.join(PROMPTS_DIR, filename);
  let text = fs.readFileSync(filePath, "utf-8");

  for (const [key, value] of Object.entries(vars)) {
    text = text.replaceAll(`{{${key}}}`, value);
  }

  if (options.singleLine) {
    return text.replace(/\s+/g, " ").trim();
  }

  return text.trim();
}
