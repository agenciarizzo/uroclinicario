#!/usr/bin/env node
/**
 * Gera `assets/origem.js` (o JS do navegador) A PARTIR do código do kit, para o teste rodar sobre o MESMO código:
 *   src/lib/origemWhatsapp.ts  (cópia exata do kit: scaffold/site-cliente/kit/src/lib/origemWhatsapp.ts do rizzo-os)
 *   src/lib/origemBrowser.ts   (captura, guarda de 90 dias, edge crm-click-ref)
 *   src/lib/origemEntrada.ts   (liga tudo em window.uroOrigem)
 * O repo é HTML puro, sem build e sem package.json: o esbuild entra por `npx`, só na hora de gerar, e a SAÍDA é commitada.
 *
 *   node scripts/gerar-origem.mjs             gera assets/origem.js
 *   node scripts/gerar-origem.mjs --conferir  falha se o commitado não bate com o que o código gera (use antes do PR)
 *   node --test src/lib/*.test.mjs                     o teste do kit (A1) + o do bundle servido (assets/origem.js)
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ESBUILD = 'esbuild@0.25.10';
const SAIDA = path.join(RAIZ, 'assets', 'origem.js');
const conferir = process.argv.includes('--conferir');
const destino = conferir ? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'origem-')), 'origem.js') : SAIDA;

execFileSync(
  'npx',
  [
    '--yes', ESBUILD, 'src/lib/origemEntrada.ts', '--bundle', '--minify', '--format=iife', '--target=es2018',
    '--legal-comments=none', '--banner:js=/* GERADO por scripts/gerar-origem.mjs a partir de src/lib/origem*.ts. Não editar à mão. */',
    `--outfile=${destino}`, '--log-level=warning',
  ],
  {cwd: RAIZ, stdio: 'inherit'},
);

if (conferir) {
  const igual = fs.readFileSync(destino, 'utf8') === fs.readFileSync(SAIDA, 'utf8');
  console.log(igual ? 'assets/origem.js confere com o código-fonte.' : 'assets/origem.js DIFERE do que o código gera: rode `node scripts/gerar-origem.mjs`.');
  process.exit(igual ? 0 : 1);
}
console.log(`gerado: ${path.relative(RAIZ, SAIDA)} (${fs.statSync(SAIDA).size} bytes)`);
