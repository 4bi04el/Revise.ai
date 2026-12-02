import { Duplex } from 'node:stream';
import { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { Express } from 'express';
import request from 'supertest';

// Uses real Node HTTP request/response streams and Express middleware, without listen().
// REVISE_TEST_TCP=1 repeats the same endpoint assertions through Supertest over loopback.
export async function inject(app: Express, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) {
  const allHeaders = { host: '127.0.0.1:3001', 'x-revise-executor': 'simulated', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers };
  if (process.env.REVISE_TEST_TCP === '1') {
    const client = request(app);
    const call = { GET: client.get, POST: client.post, PUT: client.put, DELETE: client.delete }[method].call(client, url);
    if (url.endsWith('/export')) call.buffer(true).parse((response, done) => {
      const buffers: Buffer[] = [];
      response.on('data', chunk => buffers.push(Buffer.from(chunk)));
      response.on('end', () => {
        const buffer = Buffer.concat(buffers);
        try { done(null, response.headers['content-type']?.startsWith('application/zip') ? buffer : JSON.parse(buffer.toString())); }
        catch (error) { done(error as Error, undefined); }
      });
      response.on('error', done);
    });
    for (const [key, value] of Object.entries(allHeaders)) call.set(key, value);
    if (body !== undefined) call.send(body as object);
    const response = await call;
    return { status: response.status, body: response.body, headers: response.headers as Record<string, string> };
  }
  return new Promise<{ status: number; body: any; headers: Record<string, string> }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = new Duplex({ read() {}, write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); } });
    const req = new IncomingMessage(socket as Socket);
    const input = body === undefined ? '' : JSON.stringify(body);
    req.method = method; req.url = url; req.httpVersion = '1.1'; req.httpVersionMajor = 1; req.httpVersionMinor = 1;
    req.headers = { ...allHeaders, ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(input)) }) };
    const res = new ServerResponse(req);
    res.assignSocket(socket as Socket);
    res.on('error', reject);
    res.on('finish', () => {
      const raw = Buffer.concat(chunks);
      const index = raw.indexOf('\r\n\r\n');
      const payload = raw.subarray(index + 4);
      try { resolve({ status: res.statusCode, headers: res.getHeaders() as Record<string, string>, body: String(res.getHeader('content-type')).startsWith('application/zip') ? payload : String(res.getHeader('content-type')).startsWith('text/csv') ? payload.toString() : JSON.parse(payload.toString()) }); } catch (error) { reject(error); }
      socket.destroy();
    });
    app(req, res);
    req.complete = true;
    req.push(input || null);
    if (input) req.push(null);
  });
}

export async function injectRaw(app: Express, url: string, input: Buffer, contentType: string, headers: Record<string,string> = {}) {
  const allHeaders={host:'127.0.0.1:3001','content-type':contentType,'content-length':String(input.byteLength),...headers};
  return new Promise<{status:number;body:any;headers:Record<string,string>}>((resolve,reject)=>{
    const chunks:Buffer[]=[];const socket=new Duplex({read(){},write(chunk,_encoding,callback){chunks.push(Buffer.from(chunk));callback();}});const req=new IncomingMessage(socket as Socket);req.method='POST';req.url=url;req.httpVersion='1.1';req.httpVersionMajor=1;req.httpVersionMinor=1;req.headers=allHeaders;const res=new ServerResponse(req);res.assignSocket(socket as Socket);res.on('error',reject);res.on('finish',()=>{const raw=Buffer.concat(chunks);const index=raw.indexOf('\r\n\r\n');const payload=raw.subarray(index+4);try{resolve({status:res.statusCode,headers:res.getHeaders() as Record<string,string>,body:JSON.parse(payload.toString())});}catch(error){reject(error);}socket.destroy();});app(req,res);req.complete=true;req.push(input);req.push(null);
  });
}
