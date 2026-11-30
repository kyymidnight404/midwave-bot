import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Client, GatewayIntentBits } from 'discord.js';
import { CommandHandler } from './handlers/CommandHandler.js';
import { AutoDownloaderHandler } from './handlers/AutoDownloaderHandler.js';
import { InteractionHandler } from './handlers/InteractionHandler.js';
import { PrefixCommandHandler } from './handlers/PrefixCommandHandler.js';
import { SessionManager } from './managers/SessionManager.js';
import { InviteManager } from './managers/InviteManager.js';
import { GameManager } from './managers/GameManager.js';
import { AiConversationManager } from './managers/AiConversationManager.js';
import { GameLobbyManager } from './games/utils/gameLobby.js';
import { PinterestSessionStore } from './services/pinterest/session.js';
import { CooldownManager } from './utils/cooldown.js';
import { redactSensitiveText, sanitizeError } from './utils/errorSanitizer.js';
import { GAME_TYPES } from './utils/constants.js';
import { resolvePrefix } from './utils/prefixParser.js';
import { CoinFlipGame } from './games/CoinFlipGame.js';
import { RPSGame } from './games/RPSGame.js';
import { TicTacToeGame } from './games/TicTacToeGame.js';
import readyEvent from './events/ready.js';
import interactionCreateEvent from './events/interactionCreate.js';
import messageCreateEvent from './events/messageCreate.js';
import guildMemberAddEvent from './events/guildMemberAdd.js';
import guildCreateEvent from './events/guildCreate.js';
import guildDeleteEvent from './events/guildDelete.js';
import {
  clearAllGameCenterTimers,
  purgeExpiredGameSessions,
} from './games/services/sessionService.js';
import {
  cleanupStaleTempDirs,
  defaultDownloadQueue,
  getDownloaderConfig,
} from './services/downloader.js';
import { prisma as defaultPrisma } from './services/prisma.js';
import { logger as structuredLogger } from './utils/logger.js';

/**
 * Registers all pure game engines on a GameManager instance.
 * Engines are added incrementally as each phase completes.
 */
export function registerDefaultGames(gameManager) {
  gameManager.registerGame(GAME_TYPES.COINFLIP, CoinFlipGame);
  gameManager.registerGame(GAME_TYPES.RPS, RPSGame);
  gameManager.registerGame(GAME_TYPES.TICTACTOE, TicTacToeGame);
}

/**
 * Creates and wires the Midwave Discord bot application without logging in.
 */
export async function createBotApp(options = {}) {
  const logger = options.logger ?? console;
  const client =
    options.client ??
    new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });

  const prefix = resolvePrefix(options.prefix ?? process.env.PREFIX);
  const commandHandler = options.commandHandler ?? new CommandHandler();
  await commandHandler.loadCommands();

  const cooldowns = options.cooldowns ?? new CooldownManager();
  const sessionManager = options.sessionManager ?? new SessionManager();
  const inviteManager = options.inviteManager ?? new InviteManager({ sessionManager });
  const gameManager = options.gameManager ?? new GameManager({ sessionManager, inviteManager });
  const aiConversationManager = options.aiConversationManager ?? new AiConversationManager();
  const gameLobbyManager = options.gameLobbyManager ?? new GameLobbyManager();
  const pinterestSessionStore = options.pinterestSessionStore ?? new PinterestSessionStore();

  if (!options.gameManager) {
    registerDefaultGames(gameManager);
  }

  const context = {
    client,
    prefix,
    commandHandler,
    cooldowns,
    sessionManager,
    inviteManager,
    gameManager,
    gameLobbyManager,
    aiConversationManager,
    pinterestSessionStore,
    prisma: options.prisma ?? defaultPrisma,
    logger,
  };

  const interactionHandler = new InteractionHandler({
    commandHandler,
    cooldowns,
    context,
    logger,
  });
  context.interactionHandler = interactionHandler;

  const prefixCommandHandler = new PrefixCommandHandler({
    commandHandler,
    cooldowns,
    prefix,
    context,
    logger,
  });
  context.prefixCommandHandler = prefixCommandHandler;

  const autoDownloaderHandler =
    options.autoDownloaderHandler ??
    new AutoDownloaderHandler({
      cooldowns,
      prefix,
    });
  context.autoDownloaderHandler = autoDownloaderHandler;

  let maintenanceInterval = null;
  if (!options.skipTempCleanup) {
    const runMaintenance = () => {
      cleanupStaleTempDirs(getDownloaderConfig().tempBaseDir).catch(() => {});
      purgeExpiredGameSessions({ prisma: context.prisma }).catch(() => {});
    };
    runMaintenance();
    maintenanceInterval = setInterval(runMaintenance, 30 * 60 * 1000);
    maintenanceInterval.unref?.();
  }

  let healthInterval = null;
  const shouldStartHealthLog =
    !options.skipHealthLog &&
    !process.env.NODE_TEST_CONTEXT &&
    !process.execArgv.includes('--test');
  if (shouldStartHealthLog) {
    healthInterval = setInterval(() => {
      structuredLogger.info('health', {
        uptime: Math.floor(process.uptime()),
        memory: process.memoryUsage().rss,
        guilds: client.guilds?.cache?.size ?? 0,
        queueDepth: defaultDownloadQueue.getPendingCount(),
      });
    }, 60_000);
    healthInterval.unref?.();
  }

  const events = [
    readyEvent,
    interactionCreateEvent,
    messageCreateEvent,
    guildMemberAddEvent,
    guildCreateEvent,
    guildDeleteEvent,
  ];
  for (const event of events) {
    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args, context));
    } else {
      client.on(event.name, (...args) => event.execute(...args, context));
    }
  }

  client.on?.('error', (err) => {
    logger.error?.('[Midwave] Discord client error:', sanitizeError(err));
  });

  client.on?.('warn', (message) => {
    logger.warn?.('[Midwave] Discord client warning:', redactSensitiveText(message));
  });

  client.on?.('shardDisconnect', (event, shardId) => {
    logger.warn?.(`[Midwave] Shard ${shardId} disconnected (code=${event?.code ?? 'unknown'}).`);
  });

  client.on?.('shardReconnecting', (shardId) => {
    logger.log?.(`[Midwave] Shard ${shardId} reconnecting to Discord Gateway...`);
  });

  client.on?.('shardError', (err, shardId) => {
    logger.error?.(`[Midwave] Shard ${shardId} error:`, sanitizeError(err));
  });

  client.rest?.on?.('rateLimited', (info) => {
    const retrySec =
      typeof info?.retryAfter === 'number' && Number.isFinite(info.retryAfter)
        ? (info.retryAfter / 1000).toFixed(1)
        : 'unknown';
    logger.warn?.(
      `[Midwave] Discord REST rate-limited (route=${info?.route ?? 'unknown'}, scope=${info?.scope ?? 'unknown'}, global=${Boolean(info?.global)}, retryAfter=${retrySec}s)`,
    );
  });

  return {
    client,
    prefix,
    commandHandler,
    interactionHandler,
    prefixCommandHandler,
    autoDownloaderHandler,
    cooldowns,
    sessionManager,
    inviteManager,
    gameManager,
    gameLobbyManager,
    aiConversationManager,
    pinterestSessionStore,
    context,
    shutdown: () => {
      if (maintenanceInterval) {
        clearInterval(maintenanceInterval);
        maintenanceInterval = null;
      }
      if (healthInterval) {
        clearInterval(healthInterval);
        healthInterval = null;
      }
      sessionManager.clearAll();
      inviteManager.clearAll();
      gameLobbyManager.clearAll();
      aiConversationManager.clear();
      pinterestSessionStore.clearAll();
      cooldowns.clear();
      clearAllGameCenterTimers();
      defaultDownloadQueue.drainPending('Bot shutting down.');
      client.destroy();
      if (!options.prisma) {
        return defaultPrisma.$disconnect().catch(() => {});
      }
      return Promise.resolve();
    },
  };
}

/**
 * Boots the bot and logs into Discord using `process.env.DISCORD_TOKEN`.
 */
export async function startBot() {
  if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }

  const token = process.env.DISCORD_TOKEN;
  if (!token) {
    throw new Error('Missing DISCORD_TOKEN environment variable. Check your .env file.');
  }

  const app = await createBotApp();

  const handleSignal = async (signal) => {
    structuredLogger.info('shutdown', { signal });
    try {
      await Promise.resolve(app.shutdown());
    } catch (err) {
      structuredLogger.error('shutdownError', { signal, error: sanitizeError(err) });
    }
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void handleSignal('SIGINT');
  });
  process.once('SIGTERM', () => {
    void handleSignal('SIGTERM');
  });

  process.on('unhandledRejection', (reason) => {
    structuredLogger.error('unhandledRejection', { error: sanitizeError(reason) });
  });

  process.on('uncaughtException', (err) => {
    structuredLogger.error('uncaughtException', { error: sanitizeError(err) });
    try {
      void app.shutdown();
    } catch {
      // Ignore shutdown error during crash recovery
    }
    process.exit(1);
  });

  console.log(
    `[Midwave] Starting bot (prefix=${app.prefix}, commands=${app.commandHandler.commands.size}) — connecting to Discord Gateway...`,
  );

  try {
    await app.client.login(token);
  } catch (err) {
    app.shutdown();
    throw err;
  }
  return app;
}

const isEntryPoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  startBot().catch((err) => {
    console.error('[Midwave] Fatal startup error:', sanitizeError(err));
    process.exit(1);
  });
}
