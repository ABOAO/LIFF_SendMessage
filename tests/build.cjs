const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { minify } = require('terser');

async function build() {
  const base = path.join(__dirname, '..', 'liff-starter-V2');
  const input = fs.readFileSync(base + '.js', 'utf8');
  const output = (await minify(input, { ecma: 2018 })).code + '\n';
  const target = base + '.min.js';
  const htmlPath = path.join(__dirname, '..', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const updated = html.replace(/(\.\/(?:app\.css|liff-starter-V2\.min\.js))(?:\?v=\w+)?/g, (_, file) => {
    const data = file.endsWith('.js') ? output : fs.readFileSync(path.join(__dirname, '..', file));
    return file + '?v=' + createHash('sha256').update(data).digest('hex').slice(0, 12);
  });
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== output || updated !== html) {
      throw new Error('請執行 npm --prefix tests run build 同步 V2.min.js 與靜態檔案版本');
    }
  } else {
    fs.writeFileSync(target, output);
    if (html !== updated) fs.writeFileSync(htmlPath, updated);
  }
}

build();
