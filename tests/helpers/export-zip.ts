import { execFile } from 'node:child_process';

export function readExportZip(buffer: Buffer): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', '-S', '-c', `import io,json,sys,zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    assert archive.testzip() is None
    assert all(info.date_time == (1980,1,1,0,0,0) for info in archive.infolist())
    json.dump({name: archive.read(name).decode('utf-8') for name in archive.namelist()},sys.stdout)
`], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error); else resolve(JSON.parse(stdout));
    });
    child.stdin!.end(buffer);
  });
}
