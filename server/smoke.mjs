// Calls each provider and reports what happened. Prints no key material.
//   npm run smoke
import { loadEnv } from './env.mjs';
import { pickModels } from './providers.mjs';
const keys = loadEnv();
const models = await pickModels(keys);
let failed = false;
const line = (name, key, model, error, extra = '') => {
  if (!key) { failed = true; return console.log(name + '  MISSING  the key is empty in .env.local'); }
  if (!model) { failed = true; return console.log(name + '  FAILED   ' + error); }
  console.log(name + '  OK       ' + model + extra);
};
if (keys.gemini && models.gemini) {
  // The key works if it can list models; now find one that answers right now.
  let answered = null, last = '';
  for (const id of [models.gemini, ...models.geminiFallbacks]) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${id}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': keys.gemini, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with the single word: ready' }] }] }), signal: AbortSignal.timeout(25000) }).catch((error) => ({ ok: false, status: error.name }));
    if (response.ok) { answered = id; break; }
    last = id + ' → ' + response.status;
    console.log('Gemini  …        ' + last);
  }
  if (!answered) { models.errors.gemini = 'no model answered (last: ' + last + ')'; models.gemini = null; } else models.gemini = answered;
}
line('Gemini', keys.gemini, models.gemini, models.errors.gemini);
if (keys.openai && models.openai) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + keys.openai, 'content-type': 'application/json' }, body: JSON.stringify({ model: models.openai, messages: [{ role: 'user', content: 'Reply with the single word: ready' }] }) });
  if (!response.ok) { models.errors.openai = 'model ' + models.openai + ' HTTP ' + response.status + ' ' + String((await response.json().catch(() => ({}))).error?.message).slice(0, 200); models.openai = null; }
}
line('OpenAI', keys.openai, models.openai, models.errors.openai);
process.exit(failed ? 1 : 0);
