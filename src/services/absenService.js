import { prisma as defaultPrisma } from './prisma.js';

export const ABSEN_TIMEZONE = 'Asia/Jakarta';
export const ABSEN_COOLDOWN_MS = 5_000;

/**
 * Emote untuk pesan sukses absen.
 * Mudah diganti ke custom server emoji Discord, misalnya: '<:fire_streak:123456789012345678>'
 */
export const ABSEN_STREAK_EMOTE = '<:mw_fire:1581733816232444065>';

const ONE_DAY_MS = 86_400_000;

/**
 * Formats a Date into `YYYY-MM-DD` in WIB (`Asia/Jakarta`) along with yesterday's `YYYY-MM-DD`.
 *
 * @param {Date} [date]
 * @returns {{ today: string, yesterday: string }}
 */
export function getWibDateStrings(date = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: ABSEN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

  const [year, month, day] = today.split('-').map(Number);
  const yesterdayUtc = new Date(Date.UTC(year, month - 1, day) - ONE_DAY_MS);
  const yesterday = yesterdayUtc.toISOString().slice(0, 10);

  return { today, yesterday };
}

/**
 * Records a user's daily check-in in WIB and computes the updated streak atomically.
 *
 * @param {{
 *   userId: string,
 *   prisma?: import('@prisma/client').PrismaClient,
 *   now?: () => Date,
 * }} params
 * @returns {Promise<{ alreadyCheckedIn: boolean, streak: number, lastDate: string, today: string }>}
 */
export async function performDailyAbsen({ userId, prisma = defaultPrisma, now = () => new Date() }) {
  if (!userId || typeof userId !== 'string') {
    throw new Error('User ID tidak valid untuk absen.');
  }

  const { today, yesterday } = getWibDateStrings(now());

  const runInTx = async (tx) => {
    const existing = await tx.dailyCheckin.findUnique({
      where: { userId },
    });

    if (existing && existing.lastDate === today) {
      return {
        alreadyCheckedIn: true,
        streak: existing.streak,
        lastDate: existing.lastDate,
        today,
      };
    }

    const nextStreak = existing && existing.lastDate === yesterday ? existing.streak + 1 : 1;

    const saved = await tx.dailyCheckin.upsert({
      where: { userId },
      create: {
        userId,
        lastDate: today,
        streak: nextStreak,
      },
      update: {
        lastDate: today,
        streak: nextStreak,
      },
    });

    return {
      alreadyCheckedIn: false,
      streak: saved.streak,
      lastDate: saved.lastDate,
      today,
    };
  };

  if (typeof prisma.$transaction === 'function') {
    return prisma.$transaction(runInTx);
  }
  return runInTx(prisma);
}
