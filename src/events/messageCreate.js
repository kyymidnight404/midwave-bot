import { Events } from 'discord.js';
import { handleDotTwibbonMessage } from '../prefixCommands/twibbon.js';
import { handleAfkMessage } from '../services/afkService.js';

export default {
  name: Events.MessageCreate,
  once: false,
  /**
   * @param {import('discord.js').Message} message
   * @param {{
   *   prefixCommandHandler: import('../handlers/PrefixCommandHandler.js').PrefixCommandHandler,
   *   autoDownloaderHandler?: import('../handlers/AutoDownloaderHandler.js').AutoDownloaderHandler,
   *   handleAfkMessage?: typeof handleAfkMessage,
   *   handleDotTwibbonMessage?: typeof handleDotTwibbonMessage,
   * }} context
   */
  async execute(message, context) {
    const afkProcessor = context?.handleAfkMessage ?? handleAfkMessage;
    await afkProcessor(message, context);
    const twibbonProcessor = context?.handleDotTwibbonMessage ?? handleDotTwibbonMessage;
    if (await twibbonProcessor(message, context)) {
      return;
    }
    await context.prefixCommandHandler.handle(message);
    if (context.autoDownloaderHandler) {
      await context.autoDownloaderHandler.handle(message);
    }
  },
};
