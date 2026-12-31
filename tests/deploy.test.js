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
  "inspect "*)
    [[ " $F_GONE " == *" $2 "* ]] && ! grep -q "^run -d --name $2 " "$FAKE/calls" && exit 1
    if [[ "$*" == *State.Running* ]]; then
      if [[ " $F_STOPPED " == *" $2 "* ]]; then echo false; else echo true; fi
    else echo caddy-net; fi ;;
  "build "*) [ -z "$F_BUILD_FAIL" ] ;;
  "exec caddy")
    case "$3 $4" in
      "wget -qO-") n=\${5#http://}; n=\${n%:8080/health}
        [[ " $F_DEAD $F_STOPPED " != *" $n "* ]] && echo "{\\"status\\":\\"ok\\",\\"version\\":\\"\${F_INNER_VER:-$F_VER}\\"}" ;;
      "caddy validate")
        [ -n "$F_HUP" ] && [ ! -e "$FAKE/hupped" ] && { touch "$FAKE/hupped"; kill -HUP 0; }
        [ -z "$F_VALIDATE_FAIL" ] ;;
      "caddy reload")
        n=$(grep -c "caddy reload" "$FAKE/calls")
        [[ " $F_RELOAD_FAIL_AT " == *" $n "* ]] && exit 1
        cp "$RR_SITE" "$FAKE/loaded"
        [[ " $F_RELOAD_LIES_AT " == *" $n "* ]] && exit 130
        true ;;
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
  fs.copyFileSync(site, path.join(dir, 'loaded')); // Caddy가 지금 읽어 둔 설정
  const script = path.join(repo, 'backend', 'deploy', 'rr.sh');
  const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  return {
    dir, envs, script,
    run: (...args) => {
      // setsid: 가짜 SSH 끊김(kill -HUP 0)이 테스트 프로세스까지 가지 않게
      const r = spawnSync('setsid', ['-w', 'bash', script, ...args], { env: envs, encoding: 'utf8' });
      const out = r.stdout + r.stderr, log = read(envs.RR_LOG);
      assert.ok(!(out + log).includes(SECRET), '.env 값이 출력에 있다');
      return { code: r.status, out, log };
    },
    calls: () => read(path.join(dir, 'calls')).split('\n').filter(Boolean),
    site: () => read(site),
    loaded: () => read(path.join(dir, 'loaded')),
    write: active => fs.writeFileSync(site, read(site).replace(/reading-room[a-z-]*:8080/, active + ':8080')),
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
  ['새 컨테이너가 안 뜸', { F_DEAD: 'reading-room-green' }],
  ['새 컨테이너 버전이 다름', { F_INNER_VER: 'v0.0.1' }],
  ['caddy validate 실패', { F_VALIDATE_FAIL: '1' }],
  ['caddy reload 실패', { F_RELOAD_FAIL_AT: '2' }],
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
    if (env.F_PUBLIC_VER) assert.strictEqual(count(c, /caddy reload/), 3);
    assert.match(a.loaded(), /reading-room-blue:8080/);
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

test('끊긴 배포 뒤: 파일과 Caddy가 어긋나면 먼저 맞추고 나서 남은 것을 지운다', () => {
  const a = setup({ active: 'reading-room-green' });
  a.write('reading-room-blue'); // 파일만 바뀌고 reload 전에 끊긴 상태
  assert.strictEqual(a.run('deploy').code, 0);
  const c = a.calls();
  assert.ok(c.findIndex(x => x.includes('caddy reload')) < c.indexOf('rm -f reading-room-green'), '지우기 전에 reload');
});

test('거절: 사이트 파일의 컨테이너는 죽었는데 다른 컨테이너가 떠 있다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_DEAD: 'reading-room-blue' } });
  assert.strictEqual(a.run('deploy').code, 1);
  assert.ok(!has(a.calls(), /^(rm|run|stop) /));
});

test('점검 배포: 받던 것을 멈추고 되돌리기 명령으로 새 이미지를 올린다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_STOPPED: 'reading-room-blue', F_GONE: 'reading-room reading-room-green' } });
  const r = a.run('rollback', 'v1.2.0');
  assert.strictEqual(r.code, 0, r.out);
  assert.match(a.loaded(), /reading-room-green:8080/);
});

test('점검 배포: 바깥 확인이 실패해도 멈춘 컨테이너로 되돌리지 않고 새 것을 둔다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_STOPPED: 'reading-room-blue', F_GONE: 'reading-room reading-room-green', F_PUBLIC_VER: 'v0.0.1' } });
  assert.strictEqual(a.run('rollback', 'v1.2.0').code, 1);
  assert.match(a.loaded(), /reading-room-green:8080/);
  assert.strictEqual(count(a.calls(), /^rm -f reading-room-green$/), 1, '띄우기 전 정리 한 번뿐');
});

test('SSH 끊김: 전환 도중 끊기면 파일과 Caddy를 옛 것으로 되돌리고 둘 다 남긴다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_HUP: '1' } });
  assert.strictEqual(a.run('deploy').code, 1);
  assert.match(a.site(), /reading-room-blue:8080/);
  assert.match(a.loaded(), /reading-room-blue:8080/);
  assert.ok(!has(a.calls(), /^stop /));
});

test('reload가 적용되고도 실패로 끝남: 되돌려 reload한 뒤에만 새 것을 지운다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_RELOAD_LIES_AT: '2' } });
  assert.strictEqual(a.run('deploy').code, 1);
  assert.match(a.loaded(), /reading-room-blue:8080/);
});

test('되돌리는 reload도 실패: 두 컨테이너를 모두 남긴다', () => {
  const a = setup({ active: 'reading-room-blue', env: { F_RELOAD_FAIL_AT: '2 3' } });
  const r = a.run('deploy');
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /두 컨테이너/);
  assert.strictEqual(count(a.calls(), /^rm -f reading-room-green$/), 1);
});

test('첫 전환이 끊겨 남은 reading-room도 다음 배포가 내린다', () => {
  const a = setup({ active: 'reading-room-blue' });
  assert.strictEqual(a.run('deploy').code, 0);
  assert.ok(has(a.calls(), /^stop -t 15 reading-room$/) && has(a.calls(), /^rm reading-room$/));
});
