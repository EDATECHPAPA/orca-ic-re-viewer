// Post-process wasm-bindgen output so Orca's isolated editor frame CSP never sees `new Function(...)`.
import * as fs from 'node:fs'
import * as path from 'node:path'

const pkgJs = path.resolve(process.cwd(), 'editor/pkg/ic_re_wgpu.js')
const src = fs.readFileSync(pkgJs, 'utf8')

const pattern =
  /imports\.wbg\.__wbg_newnoargs_[a-f0-9]+\s*=\s*function\(arg0,\s*arg1\)\s*\{\s*const ret = new Function\(getStringFromWasm0\(arg0,\s*arg1\)\);\s*return addHeapObject\(ret\);\s*\};/

if (!pattern.test(src)) {
  if (src.includes("body === 'return this'")) {
    console.log('ic_re_wgpu.js already patched for CSP.')
    process.exit(0)
  }
  console.warn('Warning: __wbg_newnoargs pattern not found in ic_re_wgpu.js')
  process.exit(0)
}

const replacement = `imports.wbg.__wbg_newnoargs_105ed471475aaf50 = function(arg0, arg1) {
        const body = getStringFromWasm0(arg0, arg1);
        if (body === 'return this') {
            return addHeapObject(() => globalThis);
        }
        throw new Error(\`Dynamic code generation blocked by CSP: \${body}\`);
    };`

const patched = src.replace(pattern, replacement)
fs.writeFileSync(pkgJs, patched, 'utf8')
console.log('Patched editor/pkg/ic_re_wgpu.js to remove new Function() for isolated iframe CSP.')
