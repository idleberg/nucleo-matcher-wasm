import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

const TEMP_DIR = '.build';
const OUT_DIR = 'dist';

const wasmPack = (...args: string[]) =>
	execFileSync('wasm-pack', ['build', '--no-pack', '--release', ...args], { stdio: 'inherit' });
const copy = (from: string, to: string) => copyFileSync(`${TEMP_DIR}/${from}`, `${OUT_DIR}/${to}`);

rmSync(OUT_DIR, { recursive: true, force: true });
rmSync(TEMP_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR);

// CJS files
wasmPack('--out-dir', `${TEMP_DIR}/cjs`, '--target', 'nodejs');
copy('cjs/nucleo_wasm.js', 'nucleo_wasm.cjs');

// ESM files
wasmPack('--out-dir', `${TEMP_DIR}/esm`);
copy('esm/nucleo_wasm.js', 'nucleo_wasm.mjs');
copy('esm/nucleo_wasm_bg.js', 'nucleo_wasm_bg.js');

// shared files
copy('esm/nucleo_wasm.d.ts', 'nucleo_wasm.d.ts');
copy('esm/nucleo_wasm_bg.wasm', 'nucleo_wasm_bg.wasm');
copy('esm/nucleo_wasm_bg.wasm.d.ts', 'nucleo_wasm_bg.wasm.d.ts');
