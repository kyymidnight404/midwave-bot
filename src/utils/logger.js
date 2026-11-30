import { sanitizeError } from './errorSanitizer.js';

export const LOG_LEVELS = Object.freeze({
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
});

function resolveLogLevel(rawLevel) {
  const normalized = String(rawLevel ?? 'info')
    .trim()
    .toLowerCase();
  return Object.hasOwn(LOG_LEVELS, normalized) ? normalized : 'info';
}

/**
 * Creates a lightweight console-based structured JSON logger controlled by `LOG_LEVEL`.
 *
 * @param {{ level?: string, sink?: Pick<Console, 'error' | 'warn' | 'info' | 'debug'> }} [options]
 */
export function createLogger(options = {}) {
  const sink = options.sink ?? console;

  const shouldLog = (levelName) => {
    const activeLevel = resolveLogLevel(options.level ?? process.env.LOG_LEVEL);
    return LOG_LEVELS[levelName] <= LOG_LEVELS[activeLevel];
  };

  const emit = (levelName, message, meta = {}) => {
    if (!shouldLog(levelName)) {
      return null;
    }

    const payload = {
      timestamp: new Date().toISOString(),
      level: levelName,
      message: String(message ?? ''),
      ...(meta && typeof meta === 'object' ? meta : { detail: meta }),
    };

    let line;
    try {
      line = JSON.stringify(payload);
    } catch {
      line = JSON.stringify({
        timestamp: payload.timestamp,
        level: levelName,
        message: payload.message,
        error: sanitizeError(meta),
      });
    }

    const fn =
      typeof sink[levelName] === 'function'
        ? sink[levelName].bind(sink)
        : console[levelName].bind(console);
    fn(line);
    return line;
  };

  return {
    error: (message, meta) => emit('error', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    info: (message, meta) => emit('info', message, meta),
    debug: (message, meta) => emit('debug', message, meta),
  };
}

export const logger = createLogger();
export default logger;
