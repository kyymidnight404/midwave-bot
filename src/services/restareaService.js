const ROBLOX_TIMEOUT_MS = 3000;
const API_TIMEOUT_MS = 8000;

export const ROBLOX_USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;
export const NOTES_MAX_LENGTH = 500;
export const RESTAREA_ROLES = Object.freeze({
  owner: 'Owner',
  admin: 'Admin',
  warga_ra: 'Warga RA',
});

/**
 * Reads RestArea website integration settings from environment variables.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ apiUrl: string, apiKey: string, adminRoleId: string }}
 */
export function getRestAreaConfig(env = process.env) {
  const apiUrl = String(env.WEBSITE_API_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(env.WEBSITE_API_KEY || '').trim();
  const adminRoleId = String(env.RESTAREA_ADMIN_ROLE_ID || '').trim();
  return { apiUrl, apiKey, adminRoleId };
}

/**
 * Best-effort lookup of a Roblox user avatar and canonical username via RestArea.
 * Never throws so registration still works if Roblox upstream is slow or down.
 *
 * @param {string} apiUrl
 * @param {string} username
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ robloxUserId: string, username: string, imageUrl: string } | null>}
 */
export async function fetchRobloxPreview(apiUrl, username, fetchImpl = fetch) {
  const baseUrl = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl || !ROBLOX_USERNAME_REGEX.test(String(username || '').trim())) {
    return null;
  }

  try {
    const res = await fetchImpl(
      `${baseUrl}/api/roblox-avatar?username=${encodeURIComponent(username.trim())}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(ROBLOX_TIMEOUT_MS),
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.robloxUserId || !data?.username || !data?.imageUrl) return null;
    return {
      robloxUserId: String(data.robloxUserId),
      username: String(data.username),
      imageUrl: String(data.imageUrl),
    };
  } catch {
    return null;
  }
}

function mapApiErrorMessage(status, errorCode) {
  if (status === 401 || errorCode === 'unauthorized') {
    return 'Autentikasi ke website RestArea gagal (`401`). Periksa `WEBSITE_API_KEY` di environment bot.';
  }
  if (status === 404 || errorCode === 'member_not_found') {
    return 'Anggota tersebut belum terdaftar di website RestArea.';
  }
  if (errorCode === 'discord_id_exists') {
    return 'Akun Discord tersebut sudah terdaftar di website RestArea.';
  }
  if (errorCode === 'roblox_username_exists') {
    return 'Username Roblox tersebut sudah digunakan oleh anggota lain di RestArea.';
  }
  if (status === 409 || errorCode === 'conflict') {
    return 'Data anggota konflik dengan entri yang sudah ada di RestArea.';
  }
  if (status === 400 || errorCode === 'validation_failed') {
    return 'Data yang dikirim tidak lolos validasi website RestArea. Pastikan username Roblox & avatar valid.';
  }
  return `Website RestArea mengembalikan error (${status}). Coba lagi beberapa saat lagi.`;
}

async function sendRestAreaRequest(path, method, body, options = {}) {
  const { env = process.env, fetchImpl = fetch } = options;
  const config = getRestAreaConfig(env);

  if (!config.apiUrl || !config.apiKey) {
    return {
      ok: false,
      code: 'not_configured',
      message:
        'Integrasi RestArea belum dikonfigurasi. Isi `WEBSITE_API_URL` dan `WEBSITE_API_KEY` di `.env` / panel hosting.',
    };
  }

  try {
    const res = await fetchImpl(`${config.apiUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });

    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }

    if (res.ok) {
      return { ok: true, data: json };
    }

    const code = json?.error || 'upstream_error';
    return {
      ok: false,
      code,
      message: mapApiErrorMessage(res.status, code),
    };
  } catch {
    return {
      ok: false,
      code: 'upstream_error',
      message:
        'Gagal menghubungi server website RestArea. Pastikan `WEBSITE_API_URL` dapat diakses dan coba lagi.',
    };
  }
}

/**
 * Sends a member creation request to `POST /api/members` on the RestArea website.
 */
export async function createRestAreaMember(payload, options = {}) {
  const robloxUsername = String(payload?.robloxUsername || '').trim();
  if (!ROBLOX_USERNAME_REGEX.test(robloxUsername)) {
    return {
      ok: false,
      code: 'invalid_username',
      message:
        'Username Roblox tidak valid. Gunakan 3–20 karakter huruf, angka, atau underscore (`_`).',
    };
  }

  const notes =
    typeof payload?.notes === 'string' && payload.notes.trim().length > 0
      ? payload.notes.trim().slice(0, NOTES_MAX_LENGTH)
      : null;

  const role = Object.hasOwn(RESTAREA_ROLES, String(payload?.role || ''))
    ? String(payload.role)
    : 'warga_ra';

  const body = {
    discordId: String(payload.discordId),
    discordUsername: String(payload.discordUsername).slice(0, 64),
    discordGlobalName: payload.discordGlobalName
      ? String(payload.discordGlobalName).slice(0, 64)
      : null,
    discordAvatarUrl: String(payload.discordAvatarUrl),
    robloxUsername,
    robloxUserId: payload.robloxUserId ? String(payload.robloxUserId) : null,
    guildId: String(payload.guildId),
    role,
    joinedServerAt: payload.joinedServerAt ? String(payload.joinedServerAt) : null,
    notes,
    addedByDiscordId: String(payload.addedByDiscordId),
    addedByUsername: String(payload.addedByUsername).slice(0, 64),
  };

  return sendRestAreaRequest('/api/members', 'POST', body, options);
}

/**
 * Sends a member update request to `PATCH /api/members/:discordId` on the RestArea website.
 */
export async function updateRestAreaMember(discordId, payload, options = {}) {
  const body = {
    updatedByDiscordId: String(payload.updatedByDiscordId),
    updatedByUsername: String(payload.updatedByUsername).slice(0, 64),
  };

  if (payload.robloxUsername !== undefined) {
    const robloxUsername = String(payload.robloxUsername || '').trim();
    if (!ROBLOX_USERNAME_REGEX.test(robloxUsername)) {
      return {
        ok: false,
        code: 'invalid_username',
        message:
          'Username Roblox tidak valid. Gunakan 3–20 karakter huruf, angka, atau underscore (`_`).',
      };
    }
    body.robloxUsername = robloxUsername;
  }

  if (payload.robloxUserId !== undefined) {
    body.robloxUserId = payload.robloxUserId ? String(payload.robloxUserId) : null;
  }
  if (payload.role !== undefined && Object.hasOwn(RESTAREA_ROLES, String(payload.role))) {
    body.role = String(payload.role);
  }
  if (payload.notes !== undefined) {
    body.notes =
      typeof payload.notes === 'string' && payload.notes.trim().length > 0
        ? payload.notes.trim().slice(0, NOTES_MAX_LENGTH)
        : null;
  }
  if (payload.discordUsername !== undefined) {
    body.discordUsername = String(payload.discordUsername).slice(0, 64);
  }
  if (payload.discordGlobalName !== undefined) {
    body.discordGlobalName = payload.discordGlobalName
      ? String(payload.discordGlobalName).slice(0, 64)
      : null;
  }
  if (payload.discordAvatarUrl !== undefined) {
    body.discordAvatarUrl = String(payload.discordAvatarUrl);
  }
  if (payload.joinedServerAt !== undefined) {
    body.joinedServerAt = payload.joinedServerAt ? String(payload.joinedServerAt) : null;
  }

  return sendRestAreaRequest(
    `/api/members/${encodeURIComponent(String(discordId))}`,
    'PATCH',
    body,
    options,
  );
}

/**
 * Sends a permanent member deletion request to `DELETE /api/members/:discordId`.
 */
export async function deleteRestAreaMember(discordId, actor, options = {}) {
  const body = {
    deletedByDiscordId: String(actor.deletedByDiscordId),
    deletedByUsername: String(actor.deletedByUsername).slice(0, 64),
  };

  return sendRestAreaRequest(
    `/api/members/${encodeURIComponent(String(discordId))}`,
    'DELETE',
    body,
    options,
  );
}
