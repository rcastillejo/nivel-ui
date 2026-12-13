// Stubs de comandos (curl, gh, git, supabase) para probar los scripts de staging sin
// tocar servicios reales. Cada stub registra sus argumentos y su entrada estándar, y
// responde según reglas: la primera regla cuyo `match` (expresión regular) coincide.
//
// - curl: el texto que se compara es "<MÉTODO> <URL>". Responde escribiendo `body` en el
//   archivo de `-o` (o en la salida con `-o -`) e imprimiendo `status` con el formato de
//   `-w` (acepta `%{http_code}` y `\n`). Sin regla: 404.
// - Los demás: el texto es la lista de argumentos unida por espacios. Responden con
//   `stdout`, `stderr` y `code` (0 por defecto).
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface FakeRule {
  cmd: 'curl' | 'gh' | 'git' | 'supabase';
  match: string;
  status?: number;
  body?: unknown;
  stdout?: string;
  stderr?: string;
  code?: number;
  /** Para supabase: texto que se agrega a <--workdir>/supabase/config.toml (simula `config pull`). */
  appendWorkdirConfig?: string;
}

export interface FakeCall {
  cmd: string;
  args: string[];
  stdin: string;
  /** Para curl: "<MÉTODO> <URL>"; para el resto, los argumentos unidos. */
  subject: string;
  /** Variables SUPABASE_REMOTES_* y PRODUCTION_* que el comando recibió. */
  env: Record<string, string>;
}

export interface FakeRun {
  status: number | null;
  stdout: string;
  stderr: string;
  output: string;
  calls: FakeCall[];
}

const STUB = `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
let stdin = '';
try { stdin = fs.readFileSync(0, 'utf8'); } catch (e) { stdin = ''; }
let method = 'GET';
let url = '';
let out = null;
let format = null;
if (name === 'curl') {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-X' || args[i] === '--request') method = args[++i];
    else if (args[i] === '-o' || args[i] === '--output') out = args[++i];
    else if (args[i] === '-w' || args[i] === '--write-out') format = args[++i];
    else if (/^https?:\\/\\//.test(args[i])) url = args[i];
  }
}
const subject = name === 'curl' ? method + ' ' + url : args.join(' ');
const env = {};
for (const key of Object.keys(process.env)) {
  if (/^(SUPABASE_REMOTES_|PRODUCTION_)/.test(key)) env[key] = process.env[key];
}
fs.appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ cmd: name, args, stdin, subject, env }) + '\\n');
const rules = JSON.parse(fs.readFileSync(process.env.FAKE_CLI_RULES, 'utf8'));
const rule = rules.find((r) => r.cmd === name && new RegExp(r.match).test(subject));
if (name === 'curl') {
  const body = rule && rule.body !== undefined ? (typeof rule.body === 'string' ? rule.body : JSON.stringify(rule.body)) : '';
  const status = String(rule && rule.status ? rule.status : 404);
  if (out && out !== '-') fs.writeFileSync(out, body); else process.stdout.write(body);
  process.stdout.write(format ? format.split('\\\\n').join('\\n').split('%{http_code}').join(status) : status);
  process.exit(0);
}
if (rule && rule.appendWorkdirConfig) {
  const at = args.indexOf('--workdir');
  if (at >= 0) fs.appendFileSync(path.join(args[at + 1], 'supabase', 'config.toml'), rule.appendWorkdirConfig);
}
if (rule && rule.stdout) process.stdout.write(rule.stdout);
if (rule && rule.stderr) process.stderr.write(rule.stderr);
process.exit(rule && rule.code !== undefined ? rule.code : 0);
`;

export function runWithFakeCli(
  script: string,
  args: string[],
  env: Record<string, string>,
  rules: FakeRule[],
  options: { cwd?: string } = {},
): FakeRun {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-cli-'));
  const bin = path.join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  for (const name of ['curl', 'gh', 'git', 'supabase']) {
    const file = path.join(bin, name);
    writeFileSync(file, STUB);
    chmodSync(file, 0o755);
  }
  const log = path.join(dir, 'calls.jsonl');
  const rulesFile = path.join(dir, 'rules.json');
  writeFileSync(rulesFile, JSON.stringify(rules));
  writeFileSync(log, '');

  const result = spawnSync('bash', [script, ...args], {
    cwd: options.cwd,
    env: {
      NODE_ENV: 'test',
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: dir,
      FAKE_CLI_LOG: log,
      FAKE_CLI_RULES: rulesFile,
      ...env,
    },
    input: '',
    encoding: 'utf8',
  });

  const calls: FakeCall[] = existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as FakeCall)
    : [];

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output: `${result.stdout}${result.stderr}`,
    calls,
  };
}

/** Llamadas que cambian algo: escrituras HTTP, secretos, variables, push y `gh api` con método. */
export function writes(calls: FakeCall[]): FakeCall[] {
  return calls.filter((call) => {
    if (call.cmd === 'curl') return !call.subject.startsWith('GET ');
    if (call.cmd === 'gh') {
      if (call.args[0] === 'secret' || call.args[0] === 'variable') return call.args[1] !== 'list';
      if (call.args[0] === 'api') return call.args.includes('-X') && !call.args.includes('GET');
      return false;
    }
    if (call.cmd === 'git') return call.args[0] === 'push';
    return call.cmd === 'supabase';
  });
}
