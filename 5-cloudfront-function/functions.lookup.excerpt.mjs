// DotoLink 비공개 저장소 infra/aws-prod/static-web-edge/functions.mjs 의 220~304행 발췌 (develop 1dbc6d6e1).
// CloudFront 요청 함수를 만드는 빌드 코드 중 경로 목록의 압축과 조회 부분만 옮겼다.
// releasePrograms: 경로 목록 전체를 접두어 압축으로 담던 기존 방식 (함수 크기 10KiB 제한 때문).
// LOOKUP·optimizedRequest: 목록을 16개 단위 블록으로 나누고, 블록의 첫 경로를 이진 탐색해 한 블록만 복원하는 방식.

function releasePrograms(manifest, host, screens, optimized) {
  const hashed = manifest.entries.filter(immutable).map(e => "/" + e.path).sort();
  // Lossless front coding keeps real Next exports within CloudFront's 10KiB cap.
  // No broad path prefix replaces exact inventory membership. Delimiters cannot
  // occur in a validated path. The parallel type string avoids duplicate lists.
  let previous = "";
  const entries = [...manifest.entries].sort((a, b) => a.path.localeCompare(b.path));
  const encoded = entries.map(e => {
    let n = 0; while (n < previous.length && previous[n] === e.path[n]) n++;
    const out = n.toString(36) + ":" + e.path.slice(n); previous = e.path; return out;
  }).join("|");
  const types = entries.map(e => immutable(e) ? "h" : e.kind === "payload" ? "p" : "f").join("");
  const config = { host, release: manifest.release, health: HEALTH, screens, shell: SHELL, encoded, types };
  const decode = 'CONFIG.files=[];CONFIG.payloads=[];CONFIG.hashed=[];var prev="";CONFIG.encoded.split("|").forEach(function(x,i){var s=x.indexOf(":"),p=prev.slice(0,parseInt(x.slice(0,s),36))+x.slice(s+1);CONFIG.files.push(p);if(CONFIG.types[i]==="p")CONFIG.payloads.push(p);if(CONFIG.types[i]==="h")CONFIG.hashed.push("/"+p);prev=p;});\n';
  const functions = Object.fromEntries(["api", "static", "immutable", "response", "immutable-response"].map(role => {
    const response = role.endsWith("response");
    const selected = response ? { role } : role === "api" ? { host, health: HEALTH, role } : { ...config, role };
    const code = `var CONFIG=${JSON.stringify(selected)};\n${!response && role !== "api" ? decode : ""}${response ? responseHandler.toString() : deny.toString() + "\n" + requestHandler.toString()}\nfunction handler(event) { return ${response ? "responseHandler" : "requestHandler"}(event); }\n`;
    if (optimized && (role === "static" || role === "immutable")) {
      return [role, optimizedRequest(manifest, host, role, code, screens, false)];
    }
    fail(Buffer.byteLength(code) <= 10240, "cloudfront-function-size-exceeded");
    new Script(code);
    return [role, { code, sha256: sha256(code) }];
  }));
  return { id: manifest.release, manifest_sha256: sha256(manifestBytes(manifest)), immutable_paths: hashed, functions };
}

// Same serialized request handler, with bounded lookup instead of decoding all
// 251 paths at invocation startup. Source-owned transformations are not inputs.
const LOOKUP = `function entryKind(path) {
  var blocks = CONFIG.blocks, lo = 0, hi = blocks.length - 1, chosen = -1, mid;
  while (lo <= hi) {
    mid = (lo + hi) >> 1;
    if (blocks[mid][0] <= path) { chosen = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (chosen < 0) return "";
  var block = blocks[chosen], p = block[0];
  if (p === path) return block[1][0];
  var entries = block[2].split("|"), i, s, item;
  for (i = 0; i < entries.length; i++) {
    item = entries[i]; s = item.indexOf(":");
    p = p.slice(0, parseInt(item.slice(0, s), 36)) + item.slice(s + 1);
    if (p === path) return block[1][i + 1];
    if (p > path) return "";
  }
  return "";
}
`;
function optimizedRequest(manifest, host, role, originalCode, screens = SCREENS, retainedLegalOverlay = true) {
  const entries = [...manifest.entries].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const blocks = [];
  // New inventories use fewer repeated block prefixes; sealed releases retain their exact encoding.
  const blockSize = screens === OPERATOR_SCREENS ? 32 : 16;
  for (let i = 0; i < entries.length; i += blockSize) {
    const group = entries.slice(i, i + blockSize);
    let previous = group[0].path;
    const encoded = group.slice(1).map(e => {
      let n = 0; while (n < previous.length && previous[n] === e.path[n]) n++;
      const part = n.toString(36) + ":" + e.path.slice(n); previous = e.path; return part;
    }).join("|");
    blocks.push([group[0].path, group.map(e => immutable(e) ? "h" : e.kind === "payload" ? "p" : "f").join(""), encoded]);
  }
  const config = { host, release: manifest.release, health: HEALTH, screens, shell: SHELL, role, blocks };
  let tail = originalCode.slice(originalCode.indexOf("function deny(status, release)"));
  const replace = (before, after) => {
    fail(tail.split(before).length === 2, "reconciliation-handler-shape-drift");
    tail = tail.replace(before, after);
  };
  replace("var file, detail =", "var file, fileKind, detail =");
  replace("c.files.indexOf(p.slice(1)) < 0", '(fileKind = entryKind(p.slice(1))) === ""');
  replace('c.files.indexOf(d.slice(1) + ".html") >= 0', '(fileKind = entryKind(d.slice(1) + ".html")) !== ""');
  replace("c.files.indexOf(d.slice(1)) >= 0", '(fileKind = entryKind(d.slice(1))) !== ""');
  replace('  if ((c.role === "immutable") !== (c.hashed.indexOf("/" + file) >= 0)',
    '  fileKind = fileKind || entryKind(file);\n  if ((c.role === "immutable") !== (fileKind === "h")');
  replace("c.payloads.indexOf(file) >= 0", 'fileKind === "p"');
  const lookup = retainedLegalOverlay && role === "static" ? LOOKUP.replace("function entryKind(path) {\n",
    'function entryKind(path) {\n  if (path === "legal/terms/2026-10-16.html" || path === "legal/privacy/2026-10-16.html") return "f";\n') : LOOKUP;
  if (screens === OPERATOR_SCREENS) tail = tail.split("\n").filter(line => !line.trimStart().startsWith("//")).join("\n");
  const code = `var CONFIG=${JSON.stringify(config)};\n${lookup}${tail}`;
  fail(Buffer.byteLength(code) <= 10240, "cloudfront-function-size-exceeded");
  new Script(code);
  return { code, sha256: sha256(code) };
}

