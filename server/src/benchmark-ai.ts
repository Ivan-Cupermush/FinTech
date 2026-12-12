/** Offline acceptance test. No DB, API, credentials, or transcript in the report. */
import { readFileSync, statSync } from 'node:fs';
import { ZodError } from 'zod';
import { AiUnavailableError, aiProviderFromEnv } from './services/ai';
import { transcribe, propose } from './services/meeting-ai';
import { documentAnswer } from './services/document-answer';

let phase = 'проверка конфигурации';
const seconds = (start: number) => Math.round(performance.now() - start) / 1000;

async function run() {
  const { MEETING_PYTHON, MEETING_SCRIPT, MEETING_MODEL } = process.env;
  const file = process.argv[2];
  if (!file || !MEETING_PYTHON || !MEETING_SCRIPT || !MEETING_MODEL) throw Error();
  const stat = statSync(file);
  if (!stat.isFile() || !stat.size || stat.size > 96 * 1024 ** 2) throw Error();
  const ai = aiProviderFromEnv({ ...process.env, KNOWLEDGE_AI: 'ollama', OLLAMA_CPU_ONLY: '1', OLLAMA_LOCAL_ONLY: '1' });
  if (!ai.structured || !await ai.health()) throw Error();
  process.env.MEETING_DEVICE = 'cpu';
  phase = 'распознавание речи';
  console.error('Распознаю речь…');
  const start = performance.now();
  let duration = 0;
  const text = await transcribe(readFileSync(file), MEETING_PYTHON, MEETING_SCRIPT, MEETING_MODEL, n => { duration = n; });
  const asr = seconds(start);
  phase = 'выделение поручений';
  console.error('Речь распознана за ' + asr + ' с. Извлекаю поручения…');
  const analysis = performance.now();
  let parts = 0;
  const drafts = await propose(text, ai.structured, async () => { console.error('Часть ' + (++parts)); });
  const meeting = seconds(start);
  const extraction = seconds(analysis);

  phase = 'проверка поиска и цитат';
  console.error('Проверяю базу знаний…');
  const kb = performance.now();
  const fact = 'Командировку согласует директор за три дня.';
  const question = 'Кто согласует командировку и за какой срок?';
  const vectors = await ai.embed([question, fact]);
  const chunks = [{ kind: 'doc' as const, id: 'check', title: 'Регламент', goal_title: null, score: 1, content: fact }];
  const cited = await documentAnswer(question, chunks, ai.structured);
  const unrelated = await documentAnswer('Сколько стоит поездка?', chunks, ai.structured);
  const quoteOk = cited?.content === fact + ' [1]' && cited.sources[0]?.id === 'check';
  console.log(JSON.stringify({
    audio_seconds: duration, asr_seconds: asr, extraction_seconds: extraction, meeting_seconds: meeting,
    transcript_chars: text.length, parts, drafts: drafts.length, knowledge_seconds: seconds(kb),
    vector_size: vectors[0]!.length, exact_quote: quoteOk, refused_unknown: unrelated === null,
  }));
}
run().catch((err: unknown) => {
  // Не выводим произвольные сообщения об ошибках, они могут содержать текст встречи.
  const reason = err instanceof AiUnavailableError ? err.message
    : err instanceof ZodError ? 'Формат поручений не прошёл проверку.'
    : 'Проверьте конфигурацию, модели и формат записи.';
  console.error('Ошибка на этапе «' + phase + '». ' + reason);
  process.exitCode = 1;
});
