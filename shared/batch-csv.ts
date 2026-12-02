import { maxBatchRecords, maxCsvBytes } from './batch.js';
import { settingsLimits } from './contracts.js';

export const requiredColumns = ['titulo_blog', 'subtitulo_blog'] as const;
export const csvSizeError = 'O CSV deve ter no máximo 128 KiB.';
export interface CsvRecord {
  number: number;
  title: string;
  subtitle: string;
  errors: string[];
}
export interface CsvPreview {
  columns: string[];
  records: CsvRecord[];
  errors: string[];
}

export interface CsvRows {
  header: string[];
  rows: string[][];
  count: number;
  malformedRecord: number | null;
}

export function csvFileError(csv: string) {
  if (csv.length > maxCsvBytes || new TextEncoder().encode(csv).length > maxCsvBytes) return csvSizeError;
  if (!csv.trim()) return 'O arquivo CSV está vazio.';
  if (/[\u0000\p{Cs}]/u.test(csv)) return 'O arquivo deve conter texto UTF-8 válido.';
  return '';
}

export function validateBatchRows({ header, rows, count, malformedRecord }: CsvRows): CsvPreview {
  const columns = header.map(value => value.trim());
  const errors: string[] = [];
  const missing = requiredColumns.filter(column => !columns.includes(column));
  if (missing.length) errors.push(`Cabeçalhos obrigatórios ausentes: ${missing.join(', ')}.`);
  if (columns.some(column => !column)) errors.push('Há um cabeçalho vazio.');
  if (new Set(columns).size !== columns.length) errors.push('Há cabeçalhos duplicados.');
  if (!count && malformedRecord === null) errors.push('Inclua ao menos um registro após o cabeçalho.');
  if (count > maxBatchRecords) errors.push(`O arquivo tem ${count} registros. O limite é ${maxBatchRecords}; divida o CSV em arquivos menores.`);
  if (malformedRecord === 0) errors.push('O cabeçalho do CSV contém aspas malformadas.');
  if (malformedRecord !== null && malformedRecord > 0) errors.push(`Registro ${malformedRecord}: campo entre aspas malformado.`);
  if (missing.length || columns.some(column => !column) || new Set(columns).size !== columns.length) return { columns, records: [], errors };

  const titleIndex = columns.indexOf('titulo_blog');
  const subtitleIndex = columns.indexOf('subtitulo_blog');
  const records = rows.map((row, index) => {
    const number = index + 1;
    const title = row[titleIndex]?.trim() ?? '';
    const subtitle = row[subtitleIndex]?.trim() ?? '';
    const errors: string[] = [];
    if (number > maxBatchRecords) errors.push('Registro acima do limite de importação.');
    if (row.every(value => !value.trim())) errors.push('Registro vazio.');
    else {
      if (row.length !== columns.length) errors.push(`Esperadas ${columns.length} colunas; encontradas ${row.length}.`);
      if (!title) errors.push('Informe o título.');
      if (!subtitle) errors.push('Informe o subtítulo.');
      if (title.length > settingsLimits.subject) errors.push(`Título acima de ${settingsLimits.subject} caracteres.`);
      if (subtitle.length > settingsLimits.blogSubtitle) errors.push(`Subtítulo acima de ${settingsLimits.blogSubtitle} caracteres.`);
    }
    return { number, title, subtitle, errors };
  });
  if (malformedRecord !== null && malformedRecord > 0 && malformedRecord <= maxBatchRecords + 1) {
    records.push({ number: malformedRecord, title: '', subtitle: '', errors: ['Campo entre aspas malformado.'] });
  }
  return { columns, records, errors };
}
