import { PermissionFlagsBits } from 'discord.js';
import { ANIME_MAX_QUERY_LENGTH } from '../services/animeService.js';
import { AI_MAX_QUESTION_LENGTH } from '../services/gemini.js';
import { PIN_MAX_QUERY_LENGTH } from '../services/pinterest/search.js';
import {
  LYRICS_MAX_ARTIST_LENGTH,
  LYRICS_MAX_QUERY_LENGTH,
} from '../services/lyricsService.js';
import { SOCIAL_INTERACTIONS } from '../services/otakuGifsService.js';
import { BRAT_MAX_LENGTH } from '../utils/bratGenerator.js';
import { MATH_MAX_LENGTH } from '../utils/mathEvaluator.js';
import { QC_MAX_LENGTH } from '../utils/qcGenerator.js';
import { AFK_MAX_REASON_LENGTH, WEATHER_MAX_LOCATION_LENGTH } from '../utils/constants.js';
import { FRAMES } from './frames.js';

/**
 * Centralized Discord Application Command configuration for Midwave.
 *
 * Edit this file to:
 * - Enable or disable commands (`enabled: true | false`)
 * - Rename commands, change descriptions, or adjust permissions
 * - Switch structure between `standalone`, `choice`, `subcommand`, `grouped`, or `context_message` / `context_user`
 * - Add, remove, reorder, or toggle required/optional parameters
 *
 * After editing, preview and sync changes safely via:
 * - `npm run deploy:preview`
 * - `npm run deploy` (guild / development)
 * - `npm run deploy:global` (global / production)
 */
export const commandStructure = {
  environment: {
    developmentScope: 'guild',
    productionScope: 'global',
    cleanupLegacy: true,
  },
  commands: [
    {
      name: 'autorole',
      description: 'Kelola role otomatis untuk member baru MIDWAVE BOT',
      enabled: true,
      type: 'choice',
      handler: 'autorole',
      defaultMemberPermissions: PermissionFlagsBits.Administrator,
      help: {
        category: 'general',
        visibility: 'admin',
        usage: 'autorole action:<add|delete|list> [role]',
        description: 'Kelola Auto Role untuk member baru (Admin)',
      },
      options: [
        {
          name: 'action',
          description: 'Pilih aksi Auto Role',
          type: 'string',
          required: true,
          choices: [
            { name: 'add — Tambahkan role Auto Role', value: 'add' },
            { name: 'delete — Hapus role dari Auto Role', value: 'delete' },
            { name: 'list — Tampilkan seluruh role Auto Role', value: 'list' },
          ],
        },
        {
          name: 'role',
          description: 'Role yang ditambahkan atau dihapus (untuk add/delete)',
          type: 'role',
          required: false,
        },
      ],
    },
    {
      name: 'member',
      description: 'Kelola anggota Discord & Roblox di website RestArea',
      enabled: true,
      type: 'subcommand',
      handler: 'member',
      defaultMemberPermissions: PermissionFlagsBits.Administrator,
      help: {
        category: 'general',
        visibility: 'admin',
        subcommands: {
          add: {
            usage: 'member add user:@user roblox:<username> role:<owner|admin|warga_ra> [notes]',
            description: 'Daftarkan anggota ke website RestArea (Admin)',
          },
          update: {
            usage: 'member update user:@user [roblox] [role] [notes]',
            description: 'Perbarui data anggota di website RestArea (Admin)',
          },
          delete: {
            usage: 'member delete user:@user',
            description: 'Hapus permanen anggota dari website RestArea (Admin)',
          },
        },
      },
      subcommands: [
        {
          name: 'add',
          description: 'Tambahkan anggota baru ke website RestArea',
          options: [
            {
              name: 'user',
              description: 'Member Discord yang ingin didaftarkan',
              type: 'user',
              required: true,
            },
            {
              name: 'roblox',
              description: 'Username Roblox anggota (3–20 karakter huruf/angka/underscore)',
              type: 'string',
              required: true,
              minLength: 3,
              maxLength: 20,
            },
            {
              name: 'role',
              description: 'Role anggota di komunitas RestArea',
              type: 'string',
              required: true,
              choices: [
                { name: 'Owner', value: 'owner' },
                { name: 'Admin', value: 'admin' },
                { name: 'Warga RA', value: 'warga_ra' },
              ],
            },
            {
              name: 'notes',
              description: 'Catatan admin opsional (maksimal 500 karakter)',
              type: 'string',
              required: false,
              maxLength: 500,
            },
          ],
        },
        {
          name: 'update',
          description: 'Perbarui username Roblox, role, atau catatan anggota',
          options: [
            {
              name: 'user',
              description: 'Member Discord yang ingin diperbarui',
              type: 'user',
              required: true,
            },
            {
              name: 'roblox',
              description: 'Username Roblox baru (3–20 karakter)',
              type: 'string',
              required: false,
              minLength: 3,
              maxLength: 20,
            },
            {
              name: 'role',
              description: 'Role baru anggota di RestArea',
              type: 'string',
              required: false,
              choices: [
                { name: 'Owner', value: 'owner' },
                { name: 'Admin', value: 'admin' },
                { name: 'Warga RA', value: 'warga_ra' },
              ],
            },
            {
              name: 'notes',
              description: 'Catatan baru (kosongkan untuk hapus catatan)',
              type: 'string',
              required: false,
              maxLength: 500,
            },
          ],
        },
        {
          name: 'delete',
          description: 'Hapus permanen anggota dari website RestArea',
          options: [
            {
              name: 'user',
              description: 'Member Discord yang ingin dihapus permanen',
              type: 'user',
              required: true,
            },
          ],
        },
      ],
    },
    {
      name: 'ai',
      description: 'Tanya apa saja ke Midwave AI — cerdas, ringkas, dan kontekstual',
      enabled: true,
      type: 'standalone',
      handler: 'ai',
      help: {
        category: 'ai_knowledge',
        usage: 'ai <pertanyaan>',
        prefixUsage: '{prefix}ai <pertanyaan>',
        description: 'Tanya apa saja ke Midwave AI',
      },
      options: [
        {
          name: 'question',
          description: `Pertanyaan untuk Midwave AI (maksimal ${AI_MAX_QUESTION_LENGTH} karakter)`,
          type: 'string',
          required: true,
          maxLength: AI_MAX_QUESTION_LENGTH,
        },
      ],
    },
    {
      name: 'help',
      description: 'Tampilkan panduan penggunaan command dan aturan permainan Midwave',
      enabled: true,
      type: 'standalone',
      handler: 'help',
      help: {
        category: 'general',
        usage: 'help',
        prefixName: 'menu',
        prefixUsage: '{prefix}menu',
        description: 'Tampilkan panduan command Midwave',
      },
    },
    {
      name: 'donate',
      description: 'Dukung pengembangan Midwave melalui Saweria atau Ko-fi',
      enabled: true,
      type: 'standalone',
      handler: 'donate',
      help: {
        category: 'general',
        usage: 'donate',
        description: 'Dukung pengembangan Midwave',
      },
    },
    {
      name: 'ping',
      description: 'Cek latensi dan diagnostik koneksi serta sistem Midwave',
      enabled: true,
      type: 'standalone',
      handler: 'ping',
      help: {
        category: 'general',
        usage: 'ping',
        prefixUsage: '{prefix}ping',
        description: 'Cek latensi bot Midwave & diagnostik koneksi',
      },
    },
    {
      name: 'absen',
      description: 'Absen harian untuk mencatat dan menjaga streak harian kamu',
      enabled: true,
      type: 'standalone',
      handler: 'absen',
      help: {
        category: 'general',
        usage: 'absen',
        prefixUsage: '{prefix}absen',
        description: 'Absen harian untuk mencatat streak harian',
      },
      options: [],
    },
    {
      name: 'afk',
      description: 'Atur status AFK kamu beserta alasannya',
      enabled: true,
      type: 'standalone',
      handler: 'afk',
      help: {
        category: 'general',
        usage: 'afk [alasan]',
        prefixUsage: '{prefix}afk [alasan]',
        description: 'Aktifkan status AFK dengan alasan opsional',
      },
      options: [
        {
          name: 'alasan',
          description: `Alasan AFK (opsional, maksimal ${AFK_MAX_REASON_LENGTH} karakter)`,
          type: 'string',
          required: false,
          maxLength: AFK_MAX_REASON_LENGTH,
        },
      ],
    },
    {
      name: 'twibbon',
      description: 'Pasang foto kamu ke frame twibbon lokal Midwave',
      enabled: true,
      type: 'standalone',
      handler: 'twibbon',
      help: {
        category: 'media_utilities',
        usage: 'twibbon frame:<pilihan> foto:<gambar>',
        description: 'Pasang foto kamu ke frame twibbon lokal Midwave',
      },
      options: [
        {
          name: 'frame',
          description: 'Pilih template frame twibbon',
          type: 'string',
          required: true,
          choices: Object.entries(FRAMES).map(([value, frame]) => ({
            name: frame.name,
            value,
          })),
        },
        {
          name: 'foto',
          description: 'Foto kamu (JPG/PNG/WEBP)',
          type: 'attachment',
          required: true,
        },
      ],
    },
    {
      name: 'media',
      description: 'Utilitas media Midwave: QC, Brat, Lyrics Finder, dan Downloader',
      enabled: true,
      type: 'choice',
      handler: 'media',
      actionHandlers: {
        qc: 'media.qc',
        brat: 'media.brat',
        lyrics: 'media.lyrics',
        download: 'media.download',
      },
      help: {
        category: 'media_utilities',
        actionHelp: {
          qc: {
            usage: 'media action:qc text:<teks>',
            prefixUsage: '{prefix}qc <teks>',
            description: 'Buat gambar chat screenshot WhatsApp',
          },
          brat: {
            usage: 'media action:brat text:<teks>',
            prefixUsage: '{prefix}brat <teks>',
            description: 'Buat gambar teks gaya Brat',
          },
          lyrics: {
            usage: 'media action:lyrics query:<judul>',
            prefixUsage: '{prefix}lyrics <judul>',
            description: 'Cari lirik lagu lengkap dengan cover',
          },
          download: {
            usage: 'media action:download url:<link>',
            prefixUsage: '{prefix}download <link>',
            description: 'Unduh video, audio, atau gambar dari berbagai platform via yt-dlp',
          },
        },
      },
      options: [
        {
          name: 'action',
          description: 'Pilih fitur media yang ingin dijalankan',
          type: 'string',
          required: true,
          choices: [
            { name: 'qc — Buat gambar chat screenshot WhatsApp dari teks', value: 'qc' },
            { name: 'brat — Buat gambar teks gaya Brat (1024x1024 PNG)', value: 'brat' },
            { name: 'lyrics — Cari lirik lagu lengkap dengan cover dan metadata', value: 'lyrics' },
            { name: 'download — Unduh media (YouTube, TikTok, IG, X, dll.) via yt-dlp', value: 'download' },
          ],
        },
        {
          name: 'text',
          description: `Teks untuk qc (maks ${QC_MAX_LENGTH}) atau brat (maks ${BRAT_MAX_LENGTH})`,
          type: 'string',
          required: false,
          maxLength: Math.max(QC_MAX_LENGTH, BRAT_MAX_LENGTH),
        },
        {
          name: 'query',
          description: 'Judul lagu atau kata kunci lirik (untuk lyrics)',
          type: 'string',
          required: false,
          maxLength: LYRICS_MAX_QUERY_LENGTH,
        },
        {
          name: 'artist',
          description: 'Opsional nama penyanyi/artis (untuk lyrics)',
          type: 'string',
          required: false,
          maxLength: LYRICS_MAX_ARTIST_LENGTH,
        },
        {
          name: 'url',
          description: 'Tautan publik video/audio/gambar (YouTube, TikTok, IG, X, dll.) untuk download',
          type: 'string',
          required: false,
        },
      ],
    },
    {
      name: 'math',
      description: 'Hitung ekspresi matematika secara aman dan cepat',
      enabled: true,
      type: 'standalone',
      handler: 'math',
      help: {
        category: 'media_utilities',
        usage: 'math <ekspresi>',
        prefixUsage: '{prefix}math <ekspresi>',
        description: 'Hitung ekspresi matematika',
      },
      options: [
        {
          name: 'expression',
          description: `Ekspresi matematika (maksimal ${MATH_MAX_LENGTH} karakter)`,
          type: 'string',
          required: true,
          maxLength: MATH_MAX_LENGTH,
        },
      ],
    },
    {
      name: 'weather',
      description: 'Cek prakiraan cuaca wilayah Indonesia langsung dari BMKG',
      enabled: true,
      type: 'standalone',
      handler: 'weather',
      help: {
        category: 'media_utilities',
        usage: 'weather <lokasi>',
        prefixUsage: '{prefix}weather <lokasi>',
        description: 'Cek prakiraan cuaca Indonesia dari BMKG',
      },
      options: [
        {
          name: 'location',
          description: `Nama kota, kabupaten, kecamatan, atau kode ADM4 (maks ${WEATHER_MAX_LOCATION_LENGTH} karakter)`,
          type: 'string',
          required: true,
          maxLength: WEATHER_MAX_LOCATION_LENGTH,
        },
      ],
    },
    {
      name: 'anime',
      description: 'Cari informasi lengkap anime dari AniList berdasarkan judul',
      enabled: true,
      type: 'standalone',
      handler: 'anime',
      help: {
        category: 'media_utilities',
        usage: 'anime query:<judul>',
        prefixUsage: '{prefix}anime <judul>',
        description: 'Cari informasi anime lengkap dari AniList',
      },
      options: [
        {
          name: 'query',
          description: `Judul anime yang ingin dicari (maks ${ANIME_MAX_QUERY_LENGTH} karakter)`,
          type: 'string',
          required: true,
          maxLength: ANIME_MAX_QUERY_LENGTH,
        },
      ],
    },
    {
      name: 'pin',
      description: 'Cari gambar atau video di Pinterest dengan navigasi interaktif',
      enabled: true,
      type: 'standalone',
      handler: 'pin',
      help: {
        category: 'media_utilities',
        usage: 'pin query:<kata kunci>',
        prefixUsage: '{prefix}pin <keyword>',
        description: 'Cari gambar atau video di Pinterest dengan navigasi interaktif',
      },
      options: [
        {
          name: 'query',
          description: `Kata kunci pencarian Pinterest (maks ${PIN_MAX_QUERY_LENGTH} karakter)`,
          type: 'string',
          required: true,
          maxLength: PIN_MAX_QUERY_LENGTH,
        },
      ],
    },
    {
      name: 'social',
      description: 'Lakukan interaksi sosial dan ekspresi dengan GIF anime',
      enabled: true,
      type: 'choice',
      handler: 'social',
      help: {
        category: 'social',
        usage: 'social <action> [@user]',
        prefixUsage: '{prefix}<aksi> [@user]',
        description: 'Interaksi sosial & ekspresi GIF anime',
      },
      options: [
        {
          name: 'action',
          description: 'Jenis interaksi sosial atau ekspresi',
          type: 'string',
          required: true,
          choices: Object.values(SOCIAL_INTERACTIONS).map((item) => ({
            name: `${item.command} — ${item.description}`,
            value: item.command,
          })),
        },
        {
          name: 'user',
          description: 'Pengguna target (wajib untuk hug, pat, slap, bonk, kick, poke, yeet, highfive, wave)',
          type: 'user',
          required: false,
        },
      ],
    },
  ],
};

export default commandStructure;
