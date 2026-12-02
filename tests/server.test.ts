// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createApp } from '../server/app';
import { inject } from './helpers/http';
describe('Backend local', () => {
  it('expõe saúde sem chamada IA e aplica cabeçalhos de segurança', async () => {
    const response = await inject(createApp(), 'GET', '/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', mode: 'simulated', aiEnabled: false });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
  it('não disponibiliza endpoint para comandos arbitrários', async () => {
    const response = await inject(createApp(), 'POST', '/api/generate', { command: 'anything' });
    expect(response.status).toBe(404);
  });
});
