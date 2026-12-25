/* Sobe um Postgres descartável no Docker e aplica as migrations.
   Com TEST_DATABASE_URL, usa um banco vazio já existente. */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext { databaseUrl: string }
}

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

async function connect(url: string): Promise<Client> {
  for (let attempt = 0; ; attempt++) {
    const client = new Client(url);
    client.on('error', () => {});
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (attempt >= 100) throw error;
      await sleep(200);
    }
  }
}

export default async function setup(project: TestProject) {
  let url = process.env.TEST_DATABASE_URL, container = '';
  const stop = () => { if (container) docker('rm', '-f', container); };
  try {
    if (!url) {
      container = docker('run', '-d', '--rm', '-e', 'POSTGRES_PASSWORD=teste', '-p', '127.0.0.1::5432', 'postgres:17-alpine');
      url = `postgres://postgres:teste@${docker('port', container, '5432/tcp').split('\n')[0]}/postgres`;
    }
    const client = await connect(url);
    const migrations = new URL('../migrations/', import.meta.url);
    await client.query(readFileSync(new URL('stub.sql', import.meta.url), 'utf8'));
    for (const file of readdirSync(migrations).sort()) await client.query(readFileSync(new URL(file, migrations), 'utf8'));
    await client.end();
  } catch (error) {
    stop();
    throw error;
  }
  project.provide('databaseUrl', url);
  return stop;
}
