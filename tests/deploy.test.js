// 무중단 배포 스크립트(backend/deploy/rr.sh) 검사. sudo·docker·curl·git을 가짜로 바꿔 실제 서버 없이 돌린다.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync, spawn } = require('child_process');

const SRC = path.join(__dirname, '..', 'backend', 'deploy', 'rr.sh');
const SECRET = 'SECRET-do-not-print';

const FAKES = {
  sudo: '"$@"',
  docker: `echo "$*" >> "$FAKE/calls"
case "$1 $2" in
  "image inspect") [ -z "$F_NO_IMAGE" ] ;;
  "inspect "*) echo caddy-net ;;
  "build "*) [ -z "$F_BUILD_FAIL" ] ;;
  "exec caddy")
    case "$3 $4" in
      "wget -qO-") [ -z "$F_UNHEALTHY" ] && echo "{\\"status\\":\\"ok\\",\\"version\\":\\"\${F_INNER_VER:-$F_VER}\\"}" ;;
      "caddy validate") [ -z "$F_VALIDATE_FAIL" ] ;;
      "caddy reload") [ -z "$F_RELOAD_FAIL" ] ;;
    esac ;;
  "images reading-room") printf 'v9\\nv8\\nv7\\nv6\\nv5\\nv4\\n' ;;
  *) true ;;
esac`,
  curl: `echo "curl $*" >> "$FAKE/calls"
echo "{\\"status\\":\\"ok\\",\\"version\\":\\"\${F_PUBLIC_VER:-$F_VER}\\"}"`,
  git: `echo "git $*" >> "$FAKE/calls"
case "$1" in
  pull) [ -z "$F_PULL_FAIL" ] ;;
  describe) echo "$F_VER" ;;
esac`,
};

function setup({ active = 'reading-room', pool = '5', env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-'));
  const bin = path.join(dir, 'bin'), repo = path.join(dir, 'repo');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(repo, 'backend', 'deploy'), { recursive: true });
  if (fs.existsSync(SRC)) fs.copyFileSync(SRC, path.join(repo, 'backend', 'deploy', 'rr.sh'));
  for (const [name, body] of Object.entries(FAKES)) fs.writeFileSync(path.join(bin, name), '#!/bin/bash\n' + body + '\n', { mode: 0o755 });
  fs.writeFileSync(path.join(repo, '.env'), `DATABASE_PASSWORD=${SECRET}\n${pool === null ? '' : `DB_POOL_SIZE=${pool}\n`}`);
  const site = path.join(dir, 'site.caddy');
  fs.writeFileSync(site, `readingroom.duckdns.org {\n    reverse_proxy ${active}:8080\n}\n`);
  const envs = {
    ...process.env, PATH: bin + ':' + process.env.PATH, FAKE: dir, F_VER: 'v1.2.0',
    RR_REPO: repo, RR_SITE: site, RR_LOG: path.join(dir, 'deploys.log'), RR_LOCK: path.join(dir, 'lock'),
    RR_TRIES: '2', RR_SLEEP: '0', RR_URL: 'https://example.test', ...env,
  };
  const script = path.join(repo, 'backend', 'deploy', 'rr.sh');
  const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  return {
    dir, envs, script,
    run: (...args) => {
      const r = spawnSync('bash', [script, ...args], { env: envs, encoding: 'utf8' });
      const out = r.stdout + r.stderr, log = read(envs.RR_LOG);
      assert.ok(!(out + log).includes(SECRET), '.env 값이 출력에 있다');
      return { code: r.status, out, log };
    },
    calls: () => read(path.join(dir, 'calls')).split('\n').filter(Boolean),
    site: () => read(site),
  };
}

const has = (calls, re) => calls.some(c => re.test(c));
const count = (calls, re) => calls.filter(c => re.test(c)).length;

test('배포: 처음에는 reading-room에서 blue로 넘어가고 옛 컨테이너를 내린다', () => {
  const a = setup();
  const r = a.run('deploy');
  assert.strictEqual(r.code, 0, r.out);
  const c = a.calls();
  assert.ok(has(c, /^run -d --name reading-room-blue .*--network caddy-net .*reading-room:v1\.2\.0$/));
  assert.match(a.site(), /reverse_proxy reading-room-blue:8080/);
  const stop = c.indexOf('stop -t 15 reading-room'), reload = c.findIndex(x => x.includes('caddy reload'));
  assert.ok(reload >= 0 && stop > reload, '전환 뒤에 내려야 한다');
  assert.ok(has(c, /^rm reading-room$/));
  assert.match(r.log, /v1\.2\.0/);
  assert.ok(has(c, /^rmi reading-room:v4$/) && !has(c, /^rmi reading-room:v5$/), '최근 5개만 남긴다');
});

for (const [from, to] of [['blue', 'green'], ['green', 'blue']]) {
  test(`배포: ${from}이 받는 중이면 ${to}로`, () => {
    const a = setup({ active: `reading-room-${from}` });
    assert.strictEqual(a.run('deploy').code, 0);
    assert.match(a.site(), new RegExp(`reverse_proxy reading-room-${to}:8080`));
    assert.ok(has(a.calls(), new RegExp(`^stop -t 15 reading-room-${from}$`)));
    assert.ok(!has(a.calls(), new RegExp(`^rm -f reading-room-${from}$`)), '받는 중인 것은 지우지 않는다');
  });
}

for (const [name, env] of [
  ['새 컨테이너가 안 뜸', { F_UNHEALTHY: '1' }],
  ['새 컨테이너 버전이 다름', { F_INNER_VER: 'v0.0.1' }],
  ['caddy validate 실패', { F_VALIDATE_FAIL: '1' }],
  ['caddy reload 실패', { F_RELOAD_FAIL: '1' }],
  ['바깥 주소 확인 실패', { F_PUBLIC_VER: 'v0.0.1' }],
]) {
  test(`배포 실패: ${name} → 옛 버전 그대로`, () => {
    const a = setup({ active: 'reading-room-blue', env });
    const before = a.site();
    const r = a.run('deploy');
    assert.strictEqual(r.code, 1, r.out);
    assert.strictEqual(a.site(), before);
    const c = a.calls();
    assert.ok(!has(c, /^stop .*reading-room-blue/) && !has(c, /^rm .*reading-room-blue/));
    assert.ok(c.lastIndexOf('rm -f reading-room-green') > c.findIndex(x => x.startsWith('run -d')), '새 컨테이너를 지운다');
    assert.strictEqual(r.log, '');
    if (env.F_PUBLIC_VER) assert.strictEqual(count(c, /caddy reload/), 2);
  });
}

for (const pool of [null, '0', '8']) {
  test(`배포 거절: DB_POOL_SIZE=${pool}`, () => {
    const a = setup({ pool });
    assert.strictEqual(a.run('deploy').code, 1);
    assert.ok(!has(a.calls(), /^(run|build) /));
  });
}

test('배포 거절: 사이트 파일에 reading-room 대상이 없음', () => {
  const a = setup({ active: 'something-else' });
  assert.strictEqual(a.run('deploy').code, 1);
  assert.ok(!has(a.calls(), /^(run|build) /));
});

test('배포 거절: 다른 배포가 돌고 있음', async () => {
  const a = setup();
  const holder = spawn('flock', [a.envs.RR_LOCK, 'bash', '-c', 'echo held; read _'], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise(res => holder.stdout.once('data', res));
  try {
    assert.strictEqual(a.run('deploy').code, 1);
    assert.deepStrictEqual(a.calls(), []);
  } finally {
    holder.stdin.end('\n');
    await new Promise(res => holder.once('exit', res));
  }
});

for (const [name, env] of [['git pull 실패', { F_PULL_FAIL: '1' }], ['빌드 실패', { F_BUILD_FAIL: '1' }]]) {
  test(`배포 실패: ${name} → 서버 그대로`, () => {
    const a = setup({ env });
    const before = a.site();
    assert.strictEqual(a.run('deploy').code, 1);
    assert.strictEqual(a.site(), before);
    assert.ok(!has(a.calls(), /^run /));
  });
}

test('되돌리기: 빌드 없이 그 버전 이미지로 같은 순서', () => {
  const a = setup({ active: 'reading-room-green', env: { F_VER: 'v1.1.0' } });
  const r = a.run('rollback', 'v1.1.0');
  assert.strictEqual(r.code, 0, r.out);
  assert.ok(!has(a.calls(), /^build /) && !has(a.calls(), /^git /));
  assert.ok(has(a.calls(), /^run -d --name reading-room-blue .*reading-room:v1\.1\.0$/));
  assert.match(a.site(), /reading-room-blue:8080/);
});

test('되돌리기: 이미지가 없으면 아무것도 만들지 않는다', () => {
  const a = setup({ env: { F_NO_IMAGE: '1' } });
  assert.strictEqual(a.run('rollback', 'v0.0.9').code, 1);
  assert.ok(!has(a.calls(), /^run /));
});
