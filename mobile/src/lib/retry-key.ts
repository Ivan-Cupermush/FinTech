import { newIdempotencyKey } from './client';

/** После потери ответа повторяем ту же запись, после изменения формы — новую. Только в памяти. */
export function retryKey() {
  let payload: string | undefined;
  let key = '';
  return (body: unknown) => {
    const current = JSON.stringify(body);
    if (!key || current !== payload) {
      key = newIdempotencyKey();
      payload = current;
    }
    return key;
  };
}
