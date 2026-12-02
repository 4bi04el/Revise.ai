import { execFile } from 'node:child_process';
import { maxExportContentBytes, maxExportFiles, maxExportZipBytes } from '../shared/batch-export.js';

export interface ExportFile { path: string; content: string }
export class ExportError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const safePath = /^(?:artigos\/(?:finais|rascunhos)\/|instagram\/|assuntos\/)[a-z0-9-]+\.(?:md|txt)$|^canva\/conteudos\.csv$|^manifesto\.json$|^(?:artigos|instagram|assuntos|canva)\/$/;
const script = `
import base64
import io
import json
import sys
import zipfile

files = json.load(sys.stdin)
archive = io.BytesIO()
with zipfile.ZipFile(archive, 'w', allowZip64=False) as package:
    for entry in files:
        info = zipfile.ZipInfo(entry['path'], date_time=(1980, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = ((0o40700 << 16) | 0x10) if entry['path'].endswith('/') else (0o100600 << 16)
        package.writestr(info, base64.b64decode(entry['data'], validate=True),
                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
sys.stdout.buffer.write(archive.getvalue())
`;

export function createExportZip(files: ExportFile[]): Promise<Buffer> {
  if (files.length > maxExportFiles || new Set(files.map(file => file.path)).size !== files.length
      || files.some(file => !safePath.test(file.path))
      || files.reduce((total, file) => total + Buffer.byteLength(file.content), 0) > maxExportContentBytes) {
    throw new ExportError(413, 'O pacote excede os limites ou contém um caminho inválido.');
  }
  const payload = JSON.stringify(files.map(file => ({ path: file.path, data: Buffer.from(file.content).toString('base64') })));
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', '-S', '-c', script], { shell: false, encoding: 'buffer', timeout: 10000, maxBuffer: maxExportZipBytes }, (error, stdout) => {
      if (error) { reject(new Error('Não foi possível montar o ZIP local. Confira o Python 3 e os limites de exportação.')); return; }
      resolve(stdout);
    });
    child.stdin?.on('error', () => reject(new Error('Não foi possível enviar os materiais para o compactador local.')));
    child.stdin?.end(payload, 'utf8');
  });
}
