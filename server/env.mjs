// Reads .env.local (then .env) into process.env without overriding real environment variables.
import { readFileSync } from 'node:fs';
export function loadEnv(files = ['.env.local', '.env']) {
  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || line.trim().startsWith('#')) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
      if (value && !process.env[match[1]]) process.env[match[1]] = value;
    }
  }
  return { gemini: process.env.GEMINI_API_KEY || '', openai: process.env.OPENAI_API_KEY || '' };
}
