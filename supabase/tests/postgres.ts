/* Sobe um Postgres e um PostgREST (a API de dados do Supabase) descartáveis no Docker e aplica as migrations. */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext { databaseUrl: string; apiUrl: string; jwtSecret: string }
}

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

async function retry<T>(attempt: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await attempt(); } catch (error) { if (i >= 100) throw error; }
    await sleep(200);
  }
}
async function connect(url: string): Promise<Client> {
  const client = new Client(url);
  client.on('error', () => {});
  try { await client.connect(); } catch (error) { await client.end().catch(() => {}); throw error; }
  return client;
}

export default async function setup(project: TestProject) {
  const containers: string[] = [], jwtSecret = randomBytes(32).toString('hex');
  const stop = () => { if (containers.length) docker('rm', '-f', ...containers); };
  try {
    const db = docker('run', '-d', '--rm', '-e', 'POSTGRES_PASSWORD=teste', '-p', '127.0.0.1::5432', '-p', '127.0.0.1::3000', 'postgres:17-alpine');
    containers.push(db);
    const address = (port: number) => docker('port', db, `${port}/tcp`).split('\n')[0];
    const databaseUrl = `postgres://postgres:teste@${address(5432)}/postgres`, apiUrl = `http://${address(3000)}`;
    const client = await retry(() => connect(databaseUrl));
    const migrations = new URL('../migrations/', import.meta.url);
    await client.query(readFileSync(new URL('stub.sql', import.meta.url), 'utf8'));
    for (const file of readdirSync(migrations).sort()) await client.query(readFileSync(new URL(file, migrations), 'utf8'));
    await client.end();
    containers.unshift(docker('run', '-d', '--rm', '--network', `container:${db}`, '-e', 'PGRST_DB_URI=postgres://postgres:teste@127.0.0.1:5432/postgres',
      '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', 'PGRST_DB_SCHEMAS=public', '-e', `PGRST_JWT_SECRET=${jwtSecret}`, 'postgrest/postgrest:v14.1'));
    await retry(async () => { if ((await fetch(apiUrl)).status >= 500) throw new Error('PostgREST indisponível'); });
    project.provide('databaseUrl', databaseUrl);
    project.provide('apiUrl', apiUrl);
    project.provide('jwtSecret', jwtSecret);
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
