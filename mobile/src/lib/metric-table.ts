import { parseTable } from '@offix/core';

export const MAX_TABLE_SIZE = 512 * 1024;

/** Ограничиваем также ширину до выравнивания строк в parseTable. */
export function readTable(text: string) {
  if (text.length > MAX_TABLE_SIZE) throw new Error('Размер таблицы до 512 КБ');
  if (text.includes('\0') || text.includes('\uFFFD')) throw new Error('Сохраните таблицу в UTF-8');
  let quoted = false;
  let columns = 1;
  let rows = 1;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === '\n' || ch === '\r') {
      columns = 1;
      if (++rows > 2100) throw new Error('Разделите таблицу на несколько файлов');
    } else if (ch === '\t' || ch === ',' || ch === ';') {
      if (++columns > 80) throw new Error('Оставьте в таблице колонки даты и показателя');
    }
  }
  if (quoted) throw new Error('В таблице не закрыты кавычки');
  const table = parseTable(text);
  if (!table.rows.length || table.columns.length < 2) throw new Error('Нужны строки с датой и значением');
  return table;
}
