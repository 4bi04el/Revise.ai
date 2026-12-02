import { execFile } from 'node:child_process';
import { maxBatchRecords } from '../shared/batch.js';
import { requiredColumns, type CsvRows } from '../shared/batch-csv.js';

const script = `
import csv
import io
import json
import sys

source = sys.stdin.buffer.read().decode('utf-8-sig')
required = set(${JSON.stringify(requiredColumns)})
preview_limit = ${maxBatchRecords + 1}

def candidate(delimiter):
    reader = csv.reader(io.StringIO(source, newline=''), delimiter=delimiter, strict=True)
    try:
        header = next(reader, [])
        fields = {field.strip() for field in header}
        return len(fields & required), len(header), header, reader, None
    except csv.Error:
        return -1, 0, [], reader, 0

_, _, header, reader, malformed = max(
    (candidate(','), candidate(';')), key=lambda option: option[:2]
)
rows = []
count = 0
if malformed is None:
    try:
        for row in reader:
            count += 1
            if count <= preview_limit:
                rows.append(row)
    except csv.Error:
        malformed = count + 1

json.dump({'header': header, 'rows': rows, 'count': count, 'malformedRecord': malformed}, sys.stdout)
`;

export function readCsvRows(csv: string): Promise<CsvRows> {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', '-S', '-c', script], { shell: false, encoding: 'utf8', timeout: 5000, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
      if (error) { reject(error); return; }
      try { resolve(JSON.parse(stdout)); }
      catch (failure) { reject(failure); }
    });
    child.stdin?.on('error', reject);
    child.stdin?.end(csv, 'utf8');
  });
}
