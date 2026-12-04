const COMMANDS = ['!broadcast', '!bcp', '!cancel', '!abort', '!resume', '!sync', '!yes', '!grouptags', '!migrate', '!help'];

function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  for (const cmd of COMMANDS) {
    if (trimmed === cmd) return { command: cmd, args: '' };
    if (trimmed.startsWith(cmd + ' ')) return { command: cmd, args: trimmed.slice(cmd.length).trim() };
  }
  return null;
}

function parseTagArg(args) {
  if (!args || !args.startsWith('!')) return null;
  return args.slice(1).trim().toLowerCase();
}

module.exports = { parseCommand, parseTagArg };
