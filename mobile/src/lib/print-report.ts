import { escapeHtml, reportText, type Report } from '@offix/core';

/** В печатном документе отсутствуют ссылки на внешние ресурсы и шаблонные подписи рассылки. */
export function printableReport(report: Report) {
  const blocks = reportText(report).split('\n').map((line, i) => {
    if (!line) return '';
    const tag = i === 0 ? 'h1' : i === 1 ? 'header' : ['Главное', 'Нужно решение', 'Цели'].includes(line) ? 'h2' : 'p';
    return '<' + tag + '>' + escapeHtml(line) + '</' + tag + '>';
  });
  return '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">' +
    '<style>@page{size:A4;margin:16mm}body{font:11pt/1.48 sans-serif;color:#142040;overflow-wrap:anywhere}' +
    'header{padding-bottom:14pt;border-bottom:2pt solid #405de3}h1{font-size:22pt;line-height:1.15}' +
    'h2{font-size:14pt;color:#344db6;margin-top:18pt}h1,h2{break-after:avoid;margin-bottom:6pt}' +
    'p{margin:0 0 7pt;break-inside:avoid}</style></head><body>' + blocks.join('') + '</body></html>';
}
