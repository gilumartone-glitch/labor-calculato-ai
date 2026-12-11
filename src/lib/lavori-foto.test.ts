import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), or: vi.fn(), limit: vi.fn(),
  download: vi.fn(),
}));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: mocks.createClient }));

let handler: (request: Request) => Promise<Response>;
const path = '00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.jpg';

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, or: mocks.or, limit: mocks.limit };
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.or.mockReturnValue(query);
  mocks.limit.mockResolvedValue({ data: [], error: null });
  mocks.download.mockResolvedValue({ data: new Blob(['photo']), error: null });
  mocks.createClient.mockReturnValue({ from: mocks.from, storage: { from: () => ({ download: mocks.download }) } });
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => key === 'SUPABASE_URL' ? 'https://example.test' : 'test-service-key' },
    serve: (callback: typeof handler) => { handler = callback; },
  });
  const functionPath = '../../supabase/functions/lavori-foto/index.ts';
  await import(/* @vite-ignore */ functionPath);
});

describe('lavori-foto', () => {
  it('returns 404 without login for the specified nonexistent path', async () => {
    const response = await handler(new Request(`https://example.test/lavori-foto?p=${path}`));
    expect(response.status).toBe(404);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('requires a published job and serializes both path and thumb as JSON', async () => {
    await handler(new Request(`https://example.test/lavori-foto?p=${path}`));
    expect(mocks.eq).toHaveBeenCalledWith('pubblicato', true);
    expect(mocks.or).toHaveBeenCalledWith(`foto.cs.[{"path":"${path}"}],foto.cs.[{"thumb":"${path}"}]`);
  });

  it('serves the file only after finding a matching published job', async () => {
    mocks.limit.mockResolvedValue({ data: [{ id: 'published-job' }], error: null });
    const response = await handler(new Request(`https://example.test/lavori-foto?p=${path}`));
    expect(response.status).toBe(200);
    expect(mocks.download).toHaveBeenCalledWith(path);
  });
});