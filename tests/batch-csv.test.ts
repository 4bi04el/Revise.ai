// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { maxBatchRecords, maxCsvBytes } from '../shared/batch';
import { csvFileError, validateBatchRows } from '../shared/batch-csv';
import { readCsvRows } from '../server/csv';

async function parseBatchCsv(csv: string) {
  const error = csvFileError(csv);
  return error ? { columns: [], records: [], errors: [error] } : validateBatchRows(await readCsvRows(csv));
}

const headers = 'titulo_blog,subtitulo_blog';

describe('Validação compartilhada de CSV', () => {
  it.each([',', ';'])('preserva texto e aspas com o delimitador %s', async separator => {
    const csv = ['titulo_blog', 'subtitulo_blog'].join(separator) + '\r\n'
      + ['" Título com vírgula, ponto e vírgula; e ""aspas"" "', '" Subtítulo\r\nem duas linhas "'].join(separator) + '\r\n'
      + ['"=SOMA(1;2)"', ' 0123 '].join(separator) + '\r\n';
    expect((await parseBatchCsv('\uFEFF' + csv))).toEqual({
      columns: ['titulo_blog', 'subtitulo_blog'],
      records: [
        { number: 1, title: 'Título com vírgula, ponto e vírgula; e "aspas"', subtitle: 'Subtítulo\r\nem duas linhas', errors: [] },
        { number: 2, title: '=SOMA(1;2)', subtitle: '0123', errors: [] },
      ],
      errors: [],
    });
  });

  it('associa colunas pelo nome e aceita campos extras com largura consistente', async () => {
    const preview = await parseBatchCsv(' subtitulo_blog ;referencia;titulo_blog\nSubtítulo;Dados;Título');
    expect(preview.records).toEqual([{ number: 1, title: 'Título', subtitle: 'Subtítulo', errors: [] }]);
    expect(preview.errors).toEqual([]);
  });

  it.each([
    ['', /vazio/], ['outro,subtitulo_blog\nTexto,Legenda', /obrigatórios ausentes: titulo_blog/],
    ['titulo_blog,subtitulo_blog,titulo_blog\nTexto,Subtítulo,Outro', /duplicados/],
    ['titulo_blog,subtitulo_blog,\nTexto,Subtítulo,Outro', /cabeçalho vazio/],
    [headers + '\n', /ao menos um registro/],
  ])('rejeita cabeçalhos ou arquivo vazio %j', async (csv, message) => {
    expect((await parseBatchCsv(csv)).errors.join(' ')).toMatch(message);
  });

  it('numera por registro lógico e mantém registros vazios na prévia', async () => {
    const result = await parseBatchCsv(headers + '\n"Um título\nem duas linhas",Subtítulo\n\n,Subtítulo\nTítulo,\nTítulo,Subtítulo,Extra\nSó um campo\n\n');
    expect(result.records.map(({ number, errors }) => [number, errors.join(' ')])).toEqual([
      [1, ''], [2, 'Registro vazio.'], [3, 'Informe o título.'], [4, 'Informe o subtítulo.'],
      [5, expect.stringContaining('encontradas 3')], [6, expect.stringContaining('encontradas 1')], [7, 'Registro vazio.'],
    ]);
  });

  it('rejeita aspas malformadas e campos acima do limite', async () => {
    const badQuote = await parseBatchCsv(headers + '\nTítulo,"Subtítulo sem fechamento');
    expect([...badQuote.errors, ...badQuote.records.flatMap(record => record.errors)].join(' ')).toMatch(/aspas.*malformad/i);
    const longFields = await parseBatchCsv(headers + '\n' + 'x'.repeat(201) + ',' + 'y'.repeat(501));
    expect(longFields.records[0].errors).toEqual(['Título acima de 200 caracteres.', 'Subtítulo acima de 500 caracteres.']);
  });

  it('limita bytes UTF-8 e bloqueia o lote inteiro acima de 30 registros', async () => {
    expect((await parseBatchCsv('á'.repeat(maxCsvBytes / 2 + 1))).errors.join(' ')).toContain('128 KiB');
    const csv = headers + '\n' + Array.from({ length: maxBatchRecords }, () => 'Título,Subtítulo').join('\n') + '\n';
    expect((await parseBatchCsv(csv)).errors).toEqual([]);
    expect((await parseBatchCsv(csv)).records).toHaveLength(30);
    const oversized = await parseBatchCsv(csv + 'Registro extra,Subtítulo');
    expect(oversized.errors[0]).toContain('31 registros');
    expect(oversized.records[30].errors).toEqual(['Registro acima do limite de importação.']);
  });
});
