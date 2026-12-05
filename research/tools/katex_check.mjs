import katex from "/workspace/app/node_modules/katex/dist/katex.mjs";
import fs from "fs";
const formulas = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const bad = [];
for (const f of formulas) {
  try { katex.renderToString(f, { throwOnError: true, strict: false }); }
  catch (e) { bad.push({ f, err: String(e.message).split("\n")[0].slice(0, 120) }); }
}
console.log(JSON.stringify({ total: formulas.length, bad: bad.length, samples: bad.slice(0, 40) }, null, 1));
