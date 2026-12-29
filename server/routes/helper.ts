/** The AI helper program on someone's own computer. It has its own key and no cookie. */

import { type AiAnswer, applyAi } from '../../shared/import/ai.ts';
import type { Hub } from '../hub.ts';
import { type Call, lost } from './call.ts';

export async function helper({ m, parts, req, res, ok, json }: Call, { ai, shelf }: Hub): Promise<void> {
  const id = parts[1];
  const b = m === 'POST' ? await json() : {};
  if (id === 'connect' && m === 'POST') return ok({ key: ai.connect(b.code) });
  const h = ai.helper(req.headers['x-helper-key']);
  if (id === 'next' && m === 'POST')
    return ok({ job: await ai.next(h, new Promise((r) => res.on('close', () => r()))) });
  if (id === 'report' && m === 'POST') {
    ai.report(h, b, (job, answer) =>
      applyAi(answer as AiAnswer, job.blocks!, shelf.content(job.options!.edition).content, job.options!),
    );
    return ok();
  }
  throw lost();
}
