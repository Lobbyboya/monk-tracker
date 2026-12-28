import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildHeatmapGrid, computeLevels, computeStats, demoGitHubCalendar, demoTokenUsage,
  formatCost, formatTokens, mergeTokenUsage, normalizeTokenUsage, tokenDayValues
} from './model';
import { weekday } from '../../core/dates';

describe('activity heatmap model', () => {
  it('alinha a grade de 53 semanas por domingo e oculta dias futuros', () => {
    const grid = buildHeatmapGrid('2026-12-25', 53);
    expect(grid.cells).toHaveLength(53);
    expect(weekday(grid.start)).toBe(0);
    const lastCol = grid.cells.at(-1)!;
    expect(lastCol[5]!.date).toBe('2026-12-25');
    expect(lastCol[5]!.future).toBe(false);
    expect(lastCol[6]!.future).toBe(true);
    expect(grid.months.length).toBeGreaterThanOrEqual(11);
  });

  it('distribui níveis por quartis mesmo com picos muito altos', () => {
    const levels = computeLevels({
      '2026-12-20': 100_000,
      '2026-12-21': 500_000,
      '2026-12-22': 1_200_000,
      '2026-12-23': 2_500_000,
      '2026-12-24': 50_000_000,
      '2026-12-25': 0
    });
    expect(levels['2026-12-25']).toBe(0);
    expect(levels['2026-12-20']).toBe(1);
    expect(levels['2026-12-24']).toBe(4);
    expect(levels['2026-12-22']).toBeGreaterThanOrEqual(2);
  });

  it('calcula totais, últimos 30 dias, sequência atual e pico', () => {
    const stats = computeStats({
      '2026-12-20': 5,
      '2026-12-21': 12,
      '2026-12-22': 3,
      '2026-12-24': 8
    }, '2026-12-01', '2026-12-25');
    expect(stats.total).toBe(28);
    expect(stats.today).toBe(0);
    expect(stats.currentStreak).toBe(1); // ontem estava ativo
    expect(stats.longestStreak).toBe(3);
    expect(stats.peakDay).toBe('2026-12-21');
    expect(stats.peakValue).toBe(12);
  });

  it('normaliza e mescla dados de tokens preservando registros manuais', () => {
    const existing = normalizeTokenUsage({
      syncedAt: '2026-12-24T10:00:00Z',
      days: {
        '2026-12-20': { total: 500_000, input: 100_000, output: 50_000, cache: 350_000, cost: 0.5, sources: { manual: 500_000 }, manual: true },
        'data-invalida': { total: 999 }
      }
    })!;
    expect(Object.keys(existing.days)).toEqual(['2026-12-20']);

    const incoming = normalizeTokenUsage({
      syncedAt: '2026-12-25T10:00:00Z',
      days: {
        '2026-12-20': { total: 1_000_000, input: 100_000, output: 100_000, cache: 800_000, cost: 1.2, sources: { claude: 1_000_000 } },
        '2026-12-25': { total: 2_000_000, input: 200_000, output: 100_000, cache: 1_700_000, cost: 2.0, sources: { codex: 2_000_000 } }
      },
      models: { 'claude-sonnet-5-5': { total: 1_000_000, cost: 1.2, source: 'claude' } }
    })!;

    const merged = mergeTokenUsage(existing, incoming);
    expect(merged.days['2026-12-20']!.total).toBe(1_500_000);
    expect(merged.days['2026-12-20']!.sources).toEqual({ claude: 1_000_000, manual: 500_000 });
    expect(tokenDayValues(merged, 'codex')).toEqual({ '2026-12-25': 2_000_000 });
  });

  it('formata tokens, custo e gera exemplos de demonstração consistentes', () => {
    expect(formatTokens(1_500_000)).toBe('1,5M');
    expect(formatTokens(42_300)).toBe('42,3k');
    expect(formatCost(12.5)).toBe('US$ 12,50');
    const gh = demoGitHubCalendar('2026-12-25');
    const tok = demoTokenUsage('2026-12-25');
    expect(gh.total).toBeGreaterThan(0);
    expect(Object.keys(tok.days).length).toBeGreaterThan(50);
  });

  it('escaneia logs do Claude Code e Codex sem contar duplicatas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'monk-tokens-'));
    try {
      const claudeDir = join(dir, 'claude');
      const codexDir = join(dir, 'codex');
      mkdirSync(claudeDir, { recursive: true });
      mkdirSync(codexDir, { recursive: true });

      // Claude: duas linhas para o mesmo msgId (streaming) + uma sintética ignorada
      writeFileSync(join(claudeDir, 'session.jsonl'), [
        JSON.stringify({ timestamp: '2026-12-25T15:00:00Z', requestId: 'r1', message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 500, cache_read_input_tokens: 0 } } }),
        JSON.stringify({ timestamp: '2026-12-25T15:00:01Z', requestId: 'r1', message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 250, cache_creation_input_tokens: 500, cache_read_input_tokens: 1000 } } }),
        JSON.stringify({ timestamp: '2026-12-25T15:00:02Z', requestId: 'r2', message: { id: 'm2', model: '<synthetic>', usage: { input_tokens: 999, output_tokens: 999 } } })
      ].join('\n'));

      // Codex: evento duplicado com mesmo total_tokens seguido de incremento real
      writeFileSync(join(codexDir, 'rollout.jsonl'), [
        JSON.stringify({ timestamp: '2026-12-25T16:00:00Z', type: 'turn_context', payload: { model: 'gpt-6.3-astra' } }),
        JSON.stringify({ timestamp: '2026-12-25T16:00:01Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 100, total_tokens: 1100 } } } }),
        JSON.stringify({ timestamp: '2026-12-25T16:00:02Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 100, total_tokens: 1100 } } } }),
        JSON.stringify({ timestamp: '2026-12-25T16:00:03Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 2500, cached_input_tokens: 1400, output_tokens: 300, total_tokens: 2800 } } } })
      ].join('\n'));

      const { scanAll } = await import('../../../../tools/sync-tokens.mjs');
      const result = scanAll({ claudeDir, codexDirs: [codexDir], opencodeDir: join(dir, 'none1'), geminiDir: join(dir, 'none2'), antigravityDirs: [join(dir, 'none3')] }) as {
        days: Record<string, { total: number; sources: Record<string, number> }>;
      };
      const day = result.days['2026-12-25']!;
      expect(day.sources.claude).toBe(1850); // 100 + 250 + 500 + 1000 (não duplicou m1, ignorou synthetic)
      expect(day.sources.codex).toBe(2800); // 1100 + 1700 (ignorou duplicata)
      expect(day.total).toBe(4650);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('conta o Antigravity (agy) como Gemini, uma vez por resposta, sem os pedaços', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'monk-agy-'));
    try {
      const logs = join(dir, 'brain', 'sessao', '.system_generated', 'logs');
      mkdirSync(join(logs, 'chunks', 'transcript_full'), { recursive: true });
      const lines = [
        JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-25T15:00:00Z', content: 'oi' }),
        JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-12-25T15:00:01Z', model: 'gemini-4-neon-high', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 50, response_id: 'a' }),
        JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-12-25T15:00:05Z', model: 'gemini-4-neon-high', input_tokens: 200, cache_read_tokens: 900, output_tokens: 30, response_id: 'b' }),
        JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-12-25T15:00:05Z', model: 'gemini-4-neon-high', input_tokens: 200, cache_read_tokens: 900, output_tokens: 30, response_id: 'b' })
      ].join('\n');
      writeFileSync(join(logs, 'transcript_full.jsonl'), lines);
      writeFileSync(join(logs, 'chunks', 'transcript_full', '00000000.jsonl'), lines);
      const { scanAll } = await import('../../../../tools/sync-tokens.mjs');
      const result = scanAll({ claudeDir: join(dir, 'n1'), codexDirs: [join(dir, 'n2')], opencodeDir: join(dir, 'n3'), geminiDir: join(dir, 'n4'),
        antigravityDirs: [join(dir, 'brain')] }) as { days: Record<string, { total: number; sources: Record<string, number> }> };
      expect(result.days['2026-12-25']!.sources.gemini).toBe(2180); // 1050 + 1130; a resposta repetida e os pedaços não contam
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
