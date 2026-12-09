import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRestAreaMember,
  deleteRestAreaMember,
  fetchRobloxPreview,
  getRestAreaConfig,
  updateRestAreaMember,
} from '../../src/services/restareaService.js';

const BASE_PAYLOAD = {
  discordId: '1271411215997997175',
  discordUsername: 'kyymidnight',
  discordGlobalName: 'kyy',
  discordAvatarUrl: 'https://cdn.discordapp.com/avatars/1271411215997997175/abc.png?size=256',
  robloxUsername: 'kyymidnight',
  robloxUserId: '12345',
  guildId: '987654321098765432',
  role: 'owner',
  joinedServerAt: '2026-01-15T10:00:00.000Z',
  notes: 'Anggota baru',
  addedByDiscordId: '111111111111111111',
  addedByUsername: 'admin1',
};

const VALID_ENV = {
  WEBSITE_API_URL: 'https://restarea-peach.vercel.app/',
  WEBSITE_API_KEY: 'secret_key_value',
};

describe('restareaService', () => {
  it('strips trailing slashes in getRestAreaConfig', () => {
    const cfg = getRestAreaConfig(VALID_ENV);
    assert.equal(cfg.apiUrl, 'https://restarea-peach.vercel.app');
    assert.equal(cfg.apiKey, 'secret_key_value');
  });

  it('returns not_configured when env vars are missing', async () => {
    const result = await createRestAreaMember(BASE_PAYLOAD, { env: {} });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'not_configured');
  });

  it('rejects invalid Roblox usernames locally before calling fetch', async () => {
    let called = false;
    const result = await createRestAreaMember(
      { ...BASE_PAYLOAD, robloxUsername: 'a' },
      {
        env: VALID_ENV,
        fetchImpl: async () => {
          called = true;
          throw new Error('should not be called');
        },
      },
    );
    assert.equal(called, false);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'invalid_username');
  });

  it('sends POST /api/members with x-api-key and returns ok on 201', async () => {
    let capturedUrl = '';
    let capturedHeaders = null;
    let capturedBody = null;

    const result = await createRestAreaMember(BASE_PAYLOAD, {
      env: VALID_ENV,
      fetchImpl: async (url, init) => {
        capturedUrl = url;
        capturedHeaders = init.headers;
        capturedBody = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            id: 'uuid-1',
            discordUsername: 'kyymidnight',
            robloxUsername: 'kyymidnight',
            createdAt: '2026-12-09T00:00:00.000Z',
          }),
          { status: 201 },
        );
      },
    });

    assert.equal(result.ok, true);
    assert.equal(capturedUrl, 'https://restarea-peach.vercel.app/api/members');
    assert.equal(capturedHeaders['x-api-key'], 'secret_key_value');
    assert.equal(capturedBody.discordId, '1271411215997997175');
    assert.equal(capturedBody.robloxUsername, 'kyymidnight');
    assert.equal(capturedBody.role, 'owner');
    assert.equal(capturedBody.joinedServerAt, '2026-01-15T10:00:00.000Z');
  });

  it('maps 409 discord_id_exists and roblox_username_exists clearly', async () => {
    const r1 = await createRestAreaMember(BASE_PAYLOAD, {
      env: VALID_ENV,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'discord_id_exists' }), {
          status: 409,
        }),
    });
    assert.equal(r1.ok, false);
    assert.equal(r1.code, 'discord_id_exists');

    const r2 = await createRestAreaMember(BASE_PAYLOAD, {
      env: VALID_ENV,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'roblox_username_exists' }), {
          status: 409,
        }),
    });
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'roblox_username_exists');
  });

  it('maps 401 unauthorized cleanly', async () => {
    const res = await createRestAreaMember(BASE_PAYLOAD, {
      env: VALID_ENV,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'unauthorized' }), {
          status: 401,
        }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'unauthorized');
  });

  it('returns null gracefully in fetchRobloxPreview when upstream fails', async () => {
    const preview = await fetchRobloxPreview(
      'https://restarea-peach.vercel.app',
      'Builderman',
      async () => new Response(null, { status: 502 }),
    );
    assert.equal(preview, null);
  });

  it('sends PATCH /api/members/:discordId and maps 404/409 in updateRestAreaMember', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    const okRes = await updateRestAreaMember(
      '1271411215997997175',
      {
        role: 'admin',
        robloxUsername: 'NewName',
        updatedByDiscordId: '111111111111111111',
        updatedByUsername: 'admin1',
      },
      {
        env: VALID_ENV,
        fetchImpl: async (url, init) => {
          capturedUrl = url;
          capturedMethod = init.method;
          return new Response(
            JSON.stringify({ discordUsername: 'kyymidnight', role: 'admin', robloxUsername: 'NewName' }),
            { status: 200 },
          );
        },
      },
    );
    assert.equal(okRes.ok, true);
    assert.equal(capturedMethod, 'PATCH');
    assert.equal(capturedUrl, 'https://restarea-peach.vercel.app/api/members/1271411215997997175');

    const notFoundRes = await updateRestAreaMember(
      '1271411215997997175',
      { role: 'admin', updatedByDiscordId: '111111111111111111', updatedByUsername: 'admin1' },
      {
        env: VALID_ENV,
        fetchImpl: async () => new Response(JSON.stringify({ error: 'member_not_found' }), { status: 404 }),
      },
    );
    assert.equal(notFoundRes.ok, false);
    assert.equal(notFoundRes.code, 'member_not_found');
  });

  it('sends DELETE /api/members/:discordId in deleteRestAreaMember', async () => {
    let capturedMethod = '';
    const delRes = await deleteRestAreaMember(
      '1271411215997997175',
      { deletedByDiscordId: '111111111111111111', deletedByUsername: 'admin1' },
      {
        env: VALID_ENV,
        fetchImpl: async (_url, init) => {
          capturedMethod = init.method;
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        },
      },
    );
    assert.equal(delRes.ok, true);
    assert.equal(capturedMethod, 'DELETE');
  });
});
