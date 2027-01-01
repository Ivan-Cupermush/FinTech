const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const pad = (n: number) => String(n).padStart(2, '0');

export function deadlineParts(value?: string | null) {
  if (!value) return null;
  const calendar = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = calendar ? new Date(Number(calendar[1]), Number(calendar[2]) - 1, Number(calendar[3])) : new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    (calendar &&
      (date.getDate() !== Number(calendar[3]) ||
        date.getMonth() + 1 !== Number(calendar[2]) ||
        date.getFullYear() !== Number(calendar[1])))
  )
    return null;
  const day = date.getDate();
  const month = months[date.getMonth()]!;
  const time = calendar ? null : pad(date.getHours()) + ':' + pad(date.getMinutes());
  const full = [day, month, date.getFullYear(), time].filter(Boolean).join(' ');
  return { day, month, time, full };
}
