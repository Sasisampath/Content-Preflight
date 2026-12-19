// Vercel function: every /api/* request. The same handler the local server uses (server/app.mjs).
import { handleApi } from '../server/app.mjs';
export default handleApi;
