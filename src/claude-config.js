// Helper script to configure Claude Desktop for local asjp-refs-mcp (stdio).
// Usage:
//   pnpm claude:config --print    Print the exact JSON entry without modifying any file
//   pnpm claude:config            Safely merge into Claude Desktop's claude_desktop_config.json (with backup)
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverScript = join(root, 'src', 'server.js');
const dbPath = process.env.ASJP_DB ? resolve(process.env.ASJP_DB) : join(root, 'data', 'asjp.db');

export function getClaudeConfigPath(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const appData = env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    return join(appData, 'Claude', 'claude_desktop_config.json');
  }
  if (platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Claude', 'claude_desktop_config.json');
}

export function buildServerEntry() {
  return {
    command: 'node',
    args: ['--disable-warning=ExperimentalWarning', serverScript],
    env: { ASJP_DB: dbPath },
  };
}

const args = process.argv.slice(2);
const printOnly = args.includes('--print');
const targetPath = getClaudeConfigPath();
const entry = buildServerEntry();

if (printOnly) {
  console.log(`Claude Desktop config path:\n  ${targetPath}\n`);
  console.log('Add this under "mcpServers":');
  console.log(JSON.stringify({ mcpServers: { 'asjp-references': entry } }, null, 2));
} else {
  let config = {};
  if (existsSync(targetPath)) {
    const raw = readFileSync(targetPath, 'utf8').trim();
    if (raw) config = JSON.parse(raw);
    const backup = `${targetPath}.bak`;
    copyFileSync(targetPath, backup);
    console.log(`Backup saved to: ${backup}`);
  } else {
    mkdirSync(dirname(targetPath), { recursive: true });
  }
  config.mcpServers = { ...(config.mcpServers ?? {}), 'asjp-references': entry };
  writeFileSync(targetPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  console.log(`Updated: ${targetPath}`);
  console.log('Entry written for "asjp-references". Restart Claude Desktop completely to activate it.');
}
