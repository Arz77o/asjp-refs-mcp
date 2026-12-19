#!/usr/bin/env node
// Local MCP server (stdio) exposing the ASJP metadata index to Claude Desktop and any MCP-capable agent.
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { BUILD_INFO } from './build-info.js';
import { cleanAndClassifyExistingDetailed, ensureDbReady, openDb, stats } from './db.js';
import { createMcpServer } from './mcp.js';

await ensureDbReady();
const db = openDb();
const migration = cleanAndClassifyExistingDetailed(db);
db._startupMigration = migration;
const j = migration.journals;
console.error(
  `[startup] build_id=${BUILD_INFO.build_id} migration: journals_updated=${migration.journalsUpdated} articles_updated=${migration.articlesUpdated} total_updated=${migration.totalUpdated} overrides_loaded=${migration.overridesLoaded} (${migration.overridesPath}) | journals_total=${j.total} with_articles=${j.with_articles} empty=${j.empty} domain_pairs_before=${j.domain_pairs_before} domain_pairs_after=${j.domain_pairs_after}`,
);
const server = createMcpServer(db);

await server.connect(new StdioServerTransport());
console.error('asjp-references MCP server ready', stats(db));
