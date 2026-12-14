#!/usr/bin/env node
// Local MCP server (stdio) exposing the ASJP metadata index to Claude Desktop and any MCP-capable agent.
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { ensureDbReady, openDb, stats } from './db.js';
import { createMcpServer } from './mcp.js';

await ensureDbReady();
const db = openDb();
const server = createMcpServer(db);

await server.connect(new StdioServerTransport());
console.error('asjp-references MCP server ready', stats(db));
